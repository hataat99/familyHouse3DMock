package model

import (
	"fmt"
	"math"
	"sort"
)

// Validate checks basic geometric and referential integrity of a BuildingModel.
func Validate(m BuildingModel) ValidationResult {
	var errs []ValidationIssue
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

	return ValidationResult{
		Valid:  len(errs) == 0,
		Errors: errs,
	}
}
