package assist

import (
	"context"
	"fmt"
	"math"
	"strings"

	"familyhouse3dmock/backend/internal/model"
)

type changes struct {
	removedWalls  []string
	floorRooms    []string
	addedFixtures []string
	allFixtures   []string
	solarAdded    []string
	solarRemoved  []string
}

var roofTypeName = map[string]string{"gable": "切妻屋根", "hip": "寄棟屋根", "shed": "片流れ屋根", "flat": "陸屋根"}
var facingName = map[string]string{"south": "南", "east": "東", "west": "西"}

func solarName(on bool) string {
	if on {
		return "あり"
	}
	return "なし"
}

func roomArea(p []model.Point2D) float64 {
	sum := 0.0
	for i := range p {
		q := p[(i+1)%len(p)]
		sum += p[i][0]*q[1] - q[0]*p[i][1]
	}
	return math.Abs(sum) / 2 / 1e6
}

// ComputeFacts compares both models numerically. The AI only interprets these values.
func ComputeFacts(before, after model.BuildingModel) ([]model.Fact, changes) {
	facts := []model.Fact{}
	var ch changes
	add := func(label, value string, ids ...string) {
		facts = append(facts, model.Fact{ID: fmt.Sprintf("fact-%d", len(facts)+1), Label: label, Value: value, TargetIDs: append([]string{}, ids...)})
	}

	// 家全体の案件では、建物の大きさも見た目の目安なので面積は出さない。
	if b, a := before.Exterior, after.Exterior; b != nil && a != nil {
		add("太陽光発電設備", fmt.Sprintf("現況 %s → 改修案 %s", solarName(b.Solar), solarName(a.Solar)))
		add("建物の階数", fmt.Sprintf("%d階建て", a.Stories))
		roof := roofTypeName[a.RoofType]
		if a.RoofType != "flat" {
			roof += "（主な面は" + facingName[a.RoofFacing] + "向き）"
		}
		add("屋根の形", roof)
		if a.Solar && !b.Solar {
			ch.solarAdded = []string{"fact-1"}
		} else if b.Solar && !a.Solar {
			ch.solarRemoved = []string{"fact-1"}
		}
		return facts, ch
	}

	area := roomArea(after.Floor.Outline)
	add("対象面積", fmt.Sprintf("%.1f㎡（約%.1f畳）", area, area/1.62), after.Floor.ID)

	windows := func(m model.BuildingModel) (sum float64, ids []string) {
		for _, o := range m.Openings {
			if o.Type == "window" {
				sum += o.Width * o.Height / 1e6
				ids = append(ids, o.ID)
			}
		}
		return
	}
	wb, _ := windows(before)
	wa, ids := windows(after)
	add("窓面積の合計", fmt.Sprintf("現況 %.1f㎡ → 改修案 %.1f㎡", wb, wa), ids...)

	afterWalls := map[string]bool{}
	for _, w := range after.Walls {
		afterWalls[w.ID] = true
	}
	for _, w := range before.Walls {
		if !afterWalls[w.ID] {
			ch.removedWalls = append(ch.removedWalls, w.ID)
			add("撤去する壁", fmt.Sprintf("%s（長さ %.0fmm）", w.Label, math.Hypot(w.End[0]-w.Start[0], w.End[1]-w.Start[1])), w.ID)
		}
	}

	matName := map[string]string{}
	for _, m := range after.Materials {
		matName[m.ID] = m.Name
	}
	oldFloor := map[string]string{}
	for _, r := range before.Rooms {
		oldFloor[r.ID] = r.FloorMaterialID
	}
	for _, r := range after.Rooms {
		if old, ok := oldFloor[r.ID]; ok && old != r.FloorMaterialID {
			ch.floorRooms = append(ch.floorRooms, r.ID)
			add("床の変更", fmt.Sprintf("%s: %s → %s（%.1f㎡）", r.Name, matName[old], matName[r.FloorMaterialID], roomArea(r.Polygon)), r.ID)
		}
	}

	old := map[string]model.Fixture{}
	footprint := func(list []model.Fixture) (s float64) {
		for _, f := range list {
			if f.Category == "storage" {
				s += f.Width * f.Depth / 1e6
			}
		}
		return
	}
	for _, f := range before.Fixtures {
		old[f.ID] = f
	}
	for _, f := range after.Fixtures {
		o, ok := old[f.ID]
		switch {
		case !ok:
			ch.addedFixtures = append(ch.addedFixtures, f.ID)
			ch.allFixtures = append(ch.allFixtures, f.ID)
			add("追加する設備", fmt.Sprintf("%s（幅%.0f×奥行%.0f×高さ%.0fmm）", f.Name, f.Width, f.Depth, f.Height), f.ID)
		case o.X != f.X || o.Y != f.Y:
			ch.allFixtures = append(ch.allFixtures, f.ID)
			add("移動する設備", f.Name, f.ID)
		}
		delete(old, f.ID)
	}
	for _, f := range before.Fixtures {
		if _, gone := old[f.ID]; gone {
			ch.allFixtures = append(ch.allFixtures, f.ID)
			add("撤去する設備", f.Name, f.ID)
		}
	}
	add("収納の設置面積", fmt.Sprintf("現況 %.1f㎡ → 改修案 %.1f㎡", footprint(before.Fixtures), footprint(after.Fixtures)))

	for i, a := range after.Fixtures {
		for _, b := range after.Fixtures[i+1:] {
			if a.X < b.X+b.Width && b.X < a.X+a.Width && a.Y < b.Y+b.Depth && b.Y < a.Y+a.Depth {
				add("設備の重なり", a.Name+"と"+b.Name+"の配置が重なっています", a.ID, b.ID)
			}
		}
	}
	return facts, ch
}

const diagnosePrompt = `あなたは戸建てリフォーム案を中立に評価する審査者です。提案を売り込む立場でも、否定する立場でもありません。現況（改修しない場合）と改修案を比べ、メリット、デメリット、要確認事項を挙げてください。顧客にも見せるため、専門用語を避けた短い日本語で書きます。

規則:
- 数値は facts と両モデルにあるものだけを使い、自分で数値を作らない。
- 各所見の evidence に、根拠となる facts、部材、または要望のIDを1つ以上入れる。
- メリットとデメリットに同じ厳しさを使う。件数合わせのために弱い所見を作らない。
- デメリットには、改修で失うもの、新たに増える負担、満たせない要望を含めて検討する。
- countermeasure には、デメリットを和らげる方法や確認方法を書く。メリットでは空文字にする。
- premise には、その所見が成り立つ条件を書く。
- 耐震性、壁の撤去可否、法適合、費用、工期は判定せず、必要なら kind を check にして専門家や見積りでの確認を促す。
- 情報が足りず判断できないことも check にする。
- モデルに exterior があれば家全体の太陽光設備の案件です。間取り、室内、面積には触れず、設備の有無による違いだけを評価する。発電量、売電額、節約額、パネル枚数の数値は書かない。
- 総合点や、採用すべきかどうかの結論は書かない。
- scope に、確認した範囲と確認できていない範囲を1〜2文で書く。
- title は25文字以内。`

// Diagnose evaluates a proposal. The origin of each request is not sent to the AI.
func (a *Assistant) Diagnose(ctx context.Context, brief model.Brief, before, after model.BuildingModel) (model.Diagnosis, error) {
	facts, ch := ComputeFacts(before, after)
	d := model.Diagnosis{Mode: "rules", BriefVersion: brief.Version, Facts: facts}
	if a.ai == nil {
		d.Scope = "AIは使用していません。間取りの変更内容から、一般的な確認項目だけを表示しています。"
		if after.Exterior != nil {
			d.Scope = "AIは使用していません。太陽光設備の有無の違いから、一般的な確認項目だけを表示しています。"
		}
		d.Findings = ruleFindings(ch)
		return d, nil
	}

	schema := obj(map[string]any{
		"scope": str(),
		"findings": arr(obj(map[string]any{
			"kind": enum("merit", "demerit", "check"), "perspectiveId": enum(perspectiveIDs()...),
			"title": str(), "detail": str(), "premise": str(), "countermeasure": str(),
			"confidence": enum("high", "medium", "low"), "evidence": arr(str()),
		})),
	})
	var out struct {
		Scope    string          `json:"scope"`
		Findings []model.Finding `json:"findings"`
	}
	input := map[string]any{
		"facts": facts, "existing": before, "proposal": after,
		"items": neutralItems(brief.Items), "perspectives": Perspectives,
	}
	if err := a.ai.JSON(ctx, diagnosePrompt, input, schema, &out); err != nil {
		return d, err
	}
	d.Mode = "ai"
	d.Scope = out.Scope
	var dropped int
	d.Findings, dropped = keepGrounded(out.Findings, knownIDs(facts, brief, before, after))
	if dropped > 0 {
		d.Scope += fmt.Sprintf("（根拠を確認できない所見%d件は除外しました）", dropped)
	}
	if len(d.Findings) == 0 {
		return d, fmt.Errorf("claude returned no grounded findings")
	}
	return d, nil
}

func knownIDs(facts []model.Fact, brief model.Brief, models ...model.BuildingModel) map[string]bool {
	ids := map[string]bool{}
	for _, f := range facts {
		ids[f.ID] = true
	}
	for _, it := range brief.Items {
		ids[it.ID] = true
	}
	for _, m := range models {
		ids[m.Floor.ID] = true
		for _, x := range m.Rooms {
			ids[x.ID] = true
		}
		for _, x := range m.Walls {
			ids[x.ID] = true
		}
		for _, x := range m.Openings {
			ids[x.ID] = true
		}
		for _, x := range m.Fixtures {
			ids[x.ID] = true
		}
	}
	return ids
}

// keepGrounded drops findings that cite nothing real.
func keepGrounded(in []model.Finding, known map[string]bool) ([]model.Finding, int) {
	kept := []model.Finding{}
	for _, f := range in {
		refs := []string{}
		for _, id := range f.Evidence {
			if known[id] {
				refs = append(refs, id)
			}
		}
		if len(refs) == 0 || strings.TrimSpace(f.Title) == "" {
			continue
		}
		f.Evidence = refs
		f.ID = fmt.Sprintf("finding-%d", len(kept)+1)
		f.Visible = true
		f.StaffNote = ""
		kept = append(kept, f)
	}
	return kept, len(in) - len(kept)
}

func ruleFindings(ch changes) []model.Finding {
	out := []model.Finding{}
	add := func(kind, perspective, title, detail, counter string, ids []string) {
		out = append(out, model.Finding{
			ID: fmt.Sprintf("finding-%d", len(out)+1), Kind: kind, PerspectiveID: perspective,
			Title: title, Detail: detail, Countermeasure: counter,
			Premise: "一般的な傾向であり、この住宅に固有の評価ではありません。", Confidence: "low", Evidence: ids, Visible: true,
		})
	}
	if ids := ch.solarAdded; len(ids) > 0 {
		add("merit", "water", "家で電気をつくれる", "日中に発電した電気を家で使うと、買う電気を減らせます。", "", ids)
		add("merit", "safety", "停電時の備えになる", "自立運転に対応した機器なら、停電中も日中に一部の電気を使えます。", "", ids)
		add("demerit", "maintenance", "点検と交換が必要になる", "定期的な点検のほか、将来は一部の機器の交換が必要になります。", "点検の内容と、保証の範囲を事前に確認します。", ids)
		add("demerit", "cost", "天気や時間帯で変わる", "夜間は発電せず、天気や季節でも発電量が変わります。", "電気を使う時間帯を確かめ、必要に応じて蓄電池も検討します。", ids)
		add("check", "structure", "屋根の強さと防水", "屋根が重さに耐えられるか、防水を保てるかは、この画面では判断できません。", "現地調査で屋根の傷みと下地を確認します。", ids)
		add("check", "light", "日当たりと周りの影", "隣の建物や木の影で、発電量が変わります。", "現地で影の入り方を確認し、発電の見込みを計算します。", ids)
		add("check", "privacy", "反射光と近隣への配慮", "パネルの向きによっては、反射した光が隣家に届く場合があります。", "周りの建物との位置関係を確認します。", ids)
	}
	if ids := ch.solarRemoved; len(ids) > 0 {
		add("merit", "maintenance", "点検の手間が減る", "屋根の上の設備がなくなり、点検や機器交換が不要になります。", "", ids)
		add("demerit", "cost", "買う電気が増える", "家で発電していた分の電気を、購入することになります。", "今の発電量と電気の使用量を確認します。", ids)
		add("check", "structure", "取り外した後の屋根", "固定していた部分の補修や防水が必要になる場合があります。", "現地調査で屋根の状態を確認します。", ids)
	}
	if ids := ch.removedWalls; len(ids) > 0 {
		add("merit", "flow", "部屋どうしがつながる", "壁がなくなり、行き来や会話がしやすくなります。", "", ids)
		add("demerit", "privacy", "音やにおいが広がりやすい", "壁で区切られていた音やにおいが、隣の空間に届きやすくなります。", "換気設備や、必要なときだけ閉じられる引き戸を検討します。", ids)
		add("demerit", "thermal", "冷暖房の範囲が広がる", "一度に冷暖房する空間が広くなります。", "断熱や空調の能力を合わせて確認します。", ids)
		add("check", "structure", "壁を撤去できるか", "構造上必要な壁かどうかは、この画面では判断できません。", "建築士などによる現地調査で確認します。", ids)
	}
	if ids := ch.floorRooms; len(ids) > 0 {
		add("merit", "design", "床の印象が変わる", "床の仕上げを変えることで、部屋の雰囲気を整えられます。", "", ids)
		add("check", "maintenance", "床材の手入れ方法", "水や傷への強さは製品によって異なります。", "候補製品の仕様とサンプルで確認します。", ids)
	}
	if ids := ch.addedFixtures; len(ids) > 0 {
		add("demerit", "flow", "使える床面積が減る", "設備を置いた分だけ、通路や空きスペースが狭くなります。", "図面上で、通路幅と扉の開閉を確認します。", ids)
	}
	if ids := ch.allFixtures; len(ids) > 0 {
		add("check", "water", "設備まわりの工事", "配管、電気、換気の工事が必要になる場合があります。", "現地調査で既存設備の位置を確認します。", ids)
	}
	return out
}
