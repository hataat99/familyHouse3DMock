package model

import (
	"fmt"
	"math"
	"sort"
)

// wallsOverlap reports whether two axis-aligned walls share a stretch of the same line.
func wallsOverlap(a, b Wall) bool {
	for axis := 0; axis < 2; axis++ {
		other := 1 - axis
		if a.Start[axis] != a.End[axis] || b.Start[axis] != b.End[axis] || a.Start[axis] != b.Start[axis] {
			continue
		}
		lo := math.Max(math.Min(a.Start[other], a.End[other]), math.Min(b.Start[other], b.End[other]))
		hi := math.Min(math.Max(a.Start[other], a.End[other]), math.Max(b.Start[other], b.End[other]))
		if hi-lo > 1e-6 {
			return true
		}
	}
	return false
}

// selfIntersects reports whether any two edges of the polygon properly cross.
func selfIntersects(p []Point2D) bool {
	cross := func(a, b, c Point2D) float64 {
		return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])
	}
	n := len(p)
	for i := 0; i < n; i++ {
		for j := i + 1; j < n; j++ {
			a, b, c, d := p[i], p[(i+1)%n], p[j], p[(j+1)%n]
			if cross(a, b, c)*cross(a, b, d) < 0 && cross(c, d, a)*cross(c, d, b) < 0 {
				return true
			}
		}
	}
	return false
}

// Validate checks basic geometric and referential integrity of a BuildingModel.
func Validate(m BuildingModel) ValidationResult {
	errs := []ValidationIssue{}
	add := func(code, target, msg string) {
		errs = append(errs, ValidationIssue{Code: code, Target: target, Message: msg})
	}

	if m.SchemaVersion != "1.0" {
		add("SCHEMA_VERSION", "schemaVersion", fmt.Sprintf("未対応のスキーマ版です: %s", m.SchemaVersion))
	}
	if m.Unit != "mm" {
		add("UNIT", "unit", fmt.Sprintf("単位は mm である必要があります: %s", m.Unit))
	}
	if m.Floor.CeilingHeight <= 0 {
		add("CEILING_HEIGHT", m.Floor.ID, "天井高は正の数である必要があります")
	}
	if len(m.Floor.Outline) < 3 {
		add("FLOOR_OUTLINE", m.Floor.ID, "床の外周には3点以上が必要です")
	} else if selfIntersects(m.Floor.Outline) {
		add("FLOOR_SELF_INTERSECT", m.Floor.ID, "床の外周が自己交差しています")
	}
	for i := range m.Walls {
		for j := i + 1; j < len(m.Walls); j++ {
			if wallsOverlap(m.Walls[i], m.Walls[j]) {
				add("WALL_OVERLAP", m.Walls[j].ID, fmt.Sprintf("壁が重複しています: %s と %s", m.Walls[i].ID, m.Walls[j].ID))
			}
		}
	}

	materialSet := make(map[string]bool, len(m.Materials))
	for _, mat := range m.Materials {
		if mat.ID == "" {
			add("MATERIAL_ID", "", "仕上げIDが空です")
			continue
		}
		if materialSet[mat.ID] {
			add("MATERIAL_DUP", mat.ID, "仕上げIDが重複しています")
		}
		materialSet[mat.ID] = true
	}

	wallMap := make(map[string]Wall, len(m.Walls))
	wallLength := make(map[string]float64, len(m.Walls))
	for _, w := range m.Walls {
		if w.ID == "" {
			add("WALL_ID", "", "壁IDが空です")
			continue
		}
		if _, dup := wallMap[w.ID]; dup {
			add("WALL_DUP_ID", w.ID, "壁IDが重複しています")
		}
		if w.Thickness <= 0 {
			add("WALL_THICKNESS", w.ID, "壁厚は正の数である必要があります")
		}
		if w.Height <= 0 {
			add("WALL_HEIGHT", w.ID, "壁高さは正の数である必要があります")
		}
		length := math.Hypot(w.End[0]-w.Start[0], w.End[1]-w.Start[1])
		if length <= 0 {
			add("WALL_ZERO_LEN", w.ID, "壁の長さが0です")
		}
		wallMap[w.ID] = w
		wallLength[w.ID] = length
	}

	// Check room references.
	for _, r := range m.Rooms {
		if len(r.Polygon) < 3 {
			add("ROOM_POLYGON", r.ID, "部屋ポリゴンには3点以上が必要です")
		}
		if !materialSet[r.FloorMaterialID] {
			add("ROOM_FLOOR_MAT", r.ID, fmt.Sprintf("床仕上げIDが存在しません: %s", r.FloorMaterialID))
		}
		if !materialSet[r.WallMaterialID] {
			add("ROOM_WALL_MAT", r.ID, fmt.Sprintf("壁仕上げIDが存在しません: %s", r.WallMaterialID))
		}
	}

	// Group openings by wall and check bounds + overlap.
	byWall := make(map[string][]Opening)
	openingIDs := make(map[string]bool, len(m.Openings))
	for _, op := range m.Openings {
		if op.ID == "" {
			add("OPENING_ID", "", "開口部IDが空です")
			continue
		}
		if openingIDs[op.ID] {
			add("OPENING_DUP_ID", op.ID, "開口部IDが重複しています")
		}
		openingIDs[op.ID] = true

		w, ok := wallMap[op.WallID]
		if !ok {
			add("OPENING_WALL_REF", op.ID, fmt.Sprintf("参照先の壁が存在しません: %s", op.WallID))
			continue
		}
		if op.Type != "window" && op.Type != "door" {
			add("OPENING_TYPE", op.ID, fmt.Sprintf("不正な開口部種別です: %s", op.Type))
		}
		if op.Offset < 0 || op.Width <= 0 || op.Height <= 0 || op.SillHeight < 0 {
			add("OPENING_DIM", op.ID, "開口部の寸法・位置は正の値（下端高・オフセットは0以上）である必要があります")
		}
		if op.Offset+op.Width > wallLength[op.WallID]+1e-6 {
			add("OPENING_OUT_OF_WALL", op.ID, "開口部が壁の長さをはみ出しています")
		}
		if op.SillHeight+op.Height > w.Height+1e-6 {
			add("OPENING_OUT_OF_HEIGHT", op.ID, "開口部が壁の高さを超えています")
		}
		byWall[op.WallID] = append(byWall[op.WallID], op)
	}

	for wallID, list := range byWall {
		sort.Slice(list, func(i, j int) bool {
			return list[i].Offset < list[j].Offset
		})
		for i := 1; i < len(list); i++ {
			prev := list[i-1]
			curr := list[i]
			if prev.Offset+prev.Width > curr.Offset+1e-6 {
				add("OPENING_OVERLAP", wallID, fmt.Sprintf("開口部が重複しています: %s と %s", prev.ID, curr.ID))
			}
		}
	}

	for _, f := range m.Fixtures {
		if f.Width <= 0 || f.Depth <= 0 || f.Height <= 0 {
			add("FIXTURE_DIM", f.ID, "設備・家具の寸法は正の数である必要があります")
		}
	}

	if e := m.Exterior; e != nil {
		if e.Stories < 1 || e.Stories > 3 {
			add("EXTERIOR_STORIES", "exterior", "階数は1〜3で指定してください")
		}
		switch e.RoofType {
		case "gable", "hip", "shed", "flat":
		default:
			add("EXTERIOR_ROOF", "exterior", fmt.Sprintf("不正な屋根の形です: %s", e.RoofType))
		}
		switch e.RoofFacing {
		case "south", "east", "west":
		default:
			add("EXTERIOR_FACING", "exterior", fmt.Sprintf("不正な屋根の向きです: %s", e.RoofFacing))
		}
	}

	return ValidationResult{
		Valid:  len(errs) == 0,
		Errors: errs,
	}
}
