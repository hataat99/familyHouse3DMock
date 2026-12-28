// Package assist holds the AI-backed helpers. Every result is checked by the
// program before it is returned, and each helper has a limited no-AI fallback.
package assist

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"

	"familyhouse3dmock/backend/internal/claude"
	"familyhouse3dmock/backend/internal/model"
)

type Assistant struct {
	ai *claude.Client
}

func New(ai *claude.Client) *Assistant { return &Assistant{ai: ai} }

func (a *Assistant) Enabled() bool { return a.ai != nil }

type Perspective struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Question string `json:"question"`
}

var Perspectives = []Perspective{
	{"flow", "動線・家事", "料理、洗濯、片付けで、遠回りや混み合いを感じる場面はありますか？"},
	{"light", "採光・通風", "昼間でも暗い場所や、風が通りにくい場所はありますか？"},
	{"storage", "収納", "しまう場所が足りず、出したままになっている物はありますか？"},
	{"thermal", "断熱・温熱", "冬の寒さや夏の暑さ、結露が気になる場所はありますか？"},
	{"structure", "耐震・構造", "過去の増改築や、耐震診断の記録はありますか？"},
	{"safety", "安全・バリアフリー", "段差や滑りやすさなど、危ないと感じる場所はありますか？"},
	{"water", "水まわり・設備", "設備の使いにくさや、交換したい時期はありますか？"},
	{"privacy", "音・におい・プライバシー", "音やにおい、視線が気になる場面はありますか？"},
	{"maintenance", "維持管理", "掃除や手入れで負担に感じていることはありますか？"},
	{"cost", "費用・工期", "予算の目安や、工事中に避けたい時期はありますか？"},
	{"future", "将来の家族変化", "5〜10年後に、家族構成や部屋の使い方は変わりそうですか？"},
	{"design", "デザイン", "好きな色や素材、残したい雰囲気はありますか？"},
}

func perspectiveIDs() []string {
	out := make([]string, len(Perspectives))
	for i, p := range Perspectives {
		out[i] = p.ID
	}
	return out
}

func obj(props map[string]any) map[string]any {
	req := make([]string, 0, len(props))
	for k := range props {
		req = append(req, k)
	}
	sort.Strings(req)
	return map[string]any{"type": "object", "properties": props, "required": req, "additionalProperties": false}
}
func arr(items map[string]any) map[string]any { return map[string]any{"type": "array", "items": items} }
func str() map[string]any                     { return map[string]any{"type": "string"} }
func num() map[string]any                     { return map[string]any{"type": "number"} }
func enum(v ...string) map[string]any         { return map[string]any{"type": "string", "enum": v} }

// neutralItem deliberately has no origin, so the AI cannot favour either side.
type neutralItem struct {
	ID            string `json:"id"`
	PerspectiveID string `json:"perspectiveId"`
	Text          string `json:"text"`
	Priority      string `json:"priority"`
}

func neutralItems(items []model.BriefItem) []neutralItem {
	out := make([]neutralItem, 0, len(items))
	for _, it := range items {
		out = append(out, neutralItem{it.ID, it.PerspectiveID, it.Text, it.Priority})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

type Suggestion struct {
	PerspectiveID string `json:"perspectiveId"`
	Reason        string `json:"reason"`
	Question      string `json:"question"`
	Idea          string `json:"idea"`
}

type Suggestions struct {
	Mode  string       `json:"mode"`
	Items []Suggestion `json:"items"`
}

const suggestPrompt = `あなたは戸建てリフォームの打ち合わせを補助します。入力の部屋の概要、間取り、登録済みの要望・提案を読み、検討が抜けていそうな視点を重要な順に3〜6件選んでください。
- decisions で excluded の視点は選ばない。
- reason: この間取りや要望のどこから必要と考えたかを1文で書く。
- question: 担当者が顧客にそのまま聞ける質問を1文で書く。
- existing に exterior があれば家全体の太陽光設備の案件なので、間取りや室内には触れない。
- idea: 会社から出せる提案の例を1文で書く。効果を断定せず、費用や施工可否を約束しない。`

func (a *Assistant) Suggest(ctx context.Context, brief model.Brief, existing *model.BuildingModel) (Suggestions, error) {
	out := Suggestions{Mode: "rules", Items: []Suggestion{}}
	if a.ai == nil {
		covered := map[string]bool{}
		for _, it := range brief.Items {
			covered[it.PerspectiveID] = true
		}
		for _, p := range Perspectives {
			if !covered[p.ID] && brief.Decisions[p.ID] == "" {
				out.Items = append(out.Items, Suggestion{PerspectiveID: p.ID, Reason: "まだ検討が記録されていない視点です。", Question: p.Question})
			}
		}
		return out, nil
	}
	schema := obj(map[string]any{"items": arr(obj(map[string]any{
		"perspectiveId": enum(perspectiveIDs()...), "reason": str(), "question": str(), "idea": str(),
	}))})
	input := map[string]any{
		"description": brief.Description, "items": neutralItems(brief.Items), "decisions": brief.Decisions,
		"perspectives": Perspectives, "existing": existing,
	}
	if err := a.ai.JSON(ctx, suggestPrompt, input, schema, &out); err != nil {
		return out, err
	}
	out.Mode = "ai"
	seen := map[string]bool{}
	kept := []Suggestion{}
	for _, s := range out.Items {
		if !seen[s.PerspectiveID] && brief.Decisions[s.PerspectiveID] != "excluded" {
			seen[s.PerspectiveID] = true
			kept = append(kept, s)
		}
	}
	out.Items = kept
	return out, nil
}

type Plan struct {
	Mode  string         `json:"mode"`
	Ops   []model.PlanOp `json:"ops"`
	Notes []string       `json:"notes"`
}

const planPrompt = `あなたは戸建てリフォームの簡易な提案づくりを補助します。現況モデルと要望・提案の一覧から、変更操作を作ってください。単位はmm、xは東、yは北が正、設備のx,yは南西角です。
- 使える操作: remove_wall（exterior が false の壁だけ）、set_floor（targetId は部屋ID、materialId は category が floor の仕上げ）、add_fixture、remove_fixture、move_fixture（targetId と新しい x,y）。
- 要望に必要な最小限の変更にする。設備は部屋の中に置き、出入口や通路をふさがない。
- reason に理由を1文、briefItemIds に対応する要望のIDを書く。
- 使わない文字列は空文字、数値は0にする。
- この操作で表せない要望や、壁撤去など専門家の確認が必要な点は notes に日本語で書く。`

func (a *Assistant) Plan(ctx context.Context, brief model.Brief, existing model.BuildingModel) (Plan, error) {
	if existing.Exterior != nil {
		return solarPlan(*existing.Exterior), nil
	}
	if len(brief.Items) == 0 {
		return Plan{}, ErrInput{"先に要望か提案を1件以上登録してください"}
	}
	if a.ai == nil {
		return Plan{Mode: "rules", Ops: []model.PlanOp{}, Notes: []string{"Claude APIキーが未設定です。図面上の壁・部屋・設備を選んで変更を追加してください"}}, nil
	}
	schema := obj(map[string]any{
		"ops": arr(obj(map[string]any{
			"type":     enum("remove_wall", "set_floor", "add_fixture", "remove_fixture", "move_fixture"),
			"targetId": str(), "materialId": str(), "category": str(), "name": str(),
			"x": num(), "y": num(), "width": num(), "depth": num(), "height": num(),
			"reason": str(), "briefItemIds": arr(str()),
		})),
		"notes": arr(str()),
	})
	var out Plan
	input := map[string]any{"existing": existing, "items": neutralItems(brief.Items), "description": brief.Description, "categories": categories}
	if err := a.ai.JSON(ctx, planPrompt, input, schema, &out); err != nil {
		return out, err
	}
	out.Mode = "ai"
	if out.Notes == nil {
		out.Notes = []string{}
	}
	var dropped int
	out.Ops, dropped = sanitizeOps(out.Ops, brief, existing)
	if dropped > 0 {
		out.Notes = append(out.Notes, fmt.Sprintf("現況と合わない変更%d件は除外しました", dropped))
	}
	return out, nil
}

// solarPlan needs no AI: the only change is whether the roof has solar panels.
func solarPlan(e model.Exterior) Plan {
	op := model.PlanOp{ID: "solar-1", Type: "add_solar", Reason: "屋根に太陽光発電設備を設置した状態を、今の家と見比べるためです。", BriefItemIDs: []string{}}
	if e.Solar {
		op.Type, op.Reason = "remove_solar", "太陽光発電設備を取り外した状態を、今の家と見比べるためです。"
	}
	return Plan{Mode: "rules", Ops: []model.PlanOp{op}, Notes: []string{"パネルの枚数や配置は見た目の目安です。設置できる範囲と発電量は、現地調査で確認します"}}
}

func sanitizeOps(ops []model.PlanOp, brief model.Brief, m model.BuildingModel) ([]model.PlanOp, int) {
	interior, rooms, floors, fixtures, items := map[string]bool{}, map[string]bool{}, map[string]bool{}, map[string]model.Fixture{}, map[string]bool{}
	for _, w := range m.Walls {
		interior[w.ID] = !w.Exterior
	}
	for _, r := range m.Rooms {
		rooms[r.ID] = true
	}
	for _, x := range m.Materials {
		floors[x.ID] = x.Category == "floor"
	}
	for _, f := range m.Fixtures {
		fixtures[f.ID] = f
	}
	for _, it := range brief.Items {
		items[it.ID] = true
	}
	var maxX, maxY float64
	for _, p := range m.Floor.Outline {
		maxX, maxY = math.Max(maxX, p[0]), math.Max(maxY, p[1])
	}

	kept := []model.PlanOp{}
	for _, op := range ops {
		ok := false
		switch op.Type {
		case "remove_wall":
			ok = interior[op.TargetID]
		case "set_floor":
			ok = rooms[op.TargetID] && floors[op.MaterialID]
		case "remove_fixture":
			_, ok = fixtures[op.TargetID]
		case "move_fixture":
			var f model.Fixture
			if f, ok = fixtures[op.TargetID]; ok {
				op.X, op.Y = clamp(op.X, 0, maxX-f.Width), clamp(op.Y, 0, maxY-f.Depth)
			}
		case "add_fixture":
			ok = categoryColor[op.Category] != "" && op.Width > 0 && op.Depth > 0 && op.Height > 0 && op.Width <= maxX && op.Depth <= maxY
			op.X, op.Y = clamp(op.X, 0, maxX-op.Width), clamp(op.Y, 0, maxY-op.Depth)
			op.Height = math.Min(op.Height, m.Floor.CeilingHeight)
			if strings.TrimSpace(op.Name) == "" {
				op.Name = "新しい設備"
			}
		}
		if !ok {
			continue
		}
		refs := []string{}
		for _, id := range op.BriefItemIDs {
			if items[id] {
				refs = append(refs, id)
			}
		}
		op.BriefItemIDs = refs
		op.ID = fmt.Sprintf("ai-%d", len(kept)+1)
		kept = append(kept, op)
	}
	return kept, len(ops) - len(kept)
}
