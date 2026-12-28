package assist

import (
	"context"
	"reflect"
	"testing"

	"familyhouse3dmock/backend/internal/model"
)

func twoRooms() LayoutSpec {
	return LayoutSpec{
		CeilingHeight: 2400,
		Rooms: []RoomSpec{
			{Name: "キッチン", X: 0, Y: 0, Width: 2730, Depth: 3640, FloorFinish: "tile"},
			// 40mm gap: must be snapped onto the shared wall.
			{Name: "ダイニング", X: 2770, Y: 0, Width: 3640, Depth: 4550, FloorFinish: "wood_medium"},
		},
		Openings: []OpeningSpec{
			{Room: "キッチン", Side: "east", Type: "door", Offset: 1000, Width: 850, Height: 2000},
			{Room: "ダイニング", Side: "south", Type: "window", Offset: 3000, Width: 1800, Height: 2000},
		},
		Fixtures: []FixtureSpec{{Room: "キッチン", Category: "kitchen", Name: "キッチン", X: 9999, Y: 0, Width: 2200, Depth: 650, Height: 850}},
	}
}

func interiorWall(t *testing.T, m model.BuildingModel) model.Wall {
	t.Helper()
	var found []model.Wall
	for _, w := range m.Walls {
		if !w.Exterior {
			found = append(found, w)
		}
	}
	if len(found) != 1 {
		t.Fatalf("expected one shared wall, got %d", len(found))
	}
	return found[0]
}

func TestBuildModel_LShapeSharesOneWall(t *testing.T) {
	m, notes, err := BuildModel(twoRooms())
	if err != nil {
		t.Fatal(err)
	}
	if v := model.Validate(m); !v.Valid {
		t.Fatalf("invalid model: %+v", v.Errors)
	}
	if len(notes) != 0 {
		t.Fatalf("unexpected notes: %v", notes)
	}
	w := interiorWall(t, m)
	if w.Start != (model.Point2D{2730, 0}) || w.End != (model.Point2D{2730, 3640}) {
		t.Fatalf("unexpected shared wall: %+v", w)
	}
	if len(m.Floor.Outline) != 6 {
		t.Fatalf("expected L-shaped outline, got %v", m.Floor.Outline)
	}
	if m.Openings[0].WallID != w.ID {
		t.Fatalf("door should be on the shared wall")
	}
	if f := m.Fixtures[0]; f.X+f.Width > 2730 {
		t.Fatalf("fixture must stay inside its room: %+v", f)
	}
}

func TestBuildModel_RejectsOverlapAndGap(t *testing.T) {
	s := twoRooms()
	s.Rooms[1].X = 1000
	if _, _, err := BuildModel(s); err == nil {
		t.Fatal("overlap must be rejected")
	}
	s.Rooms[1].X = 9000
	if _, _, err := BuildModel(s); err == nil {
		t.Fatal("detached rooms must be rejected")
	}
}

func TestLayout_WithoutAI(t *testing.T) {
	d, err := New(nil).Layout(context.Background(), LayoutRequest{Description: "キッチンは約６畳、ダイニング 8畳です"})
	if err != nil {
		t.Fatal(err)
	}
	if d.Mode != "rules" || len(d.Model.Rooms) != 2 {
		t.Fatalf("unexpected draft: %+v", d)
	}
	if _, err := New(nil).Layout(context.Background(), LayoutRequest{Description: "古い家です"}); err == nil {
		t.Fatal("unreadable description must be rejected")
	}
}

func TestNeutralItems_HideOrigin(t *testing.T) {
	customer := []model.BriefItem{{ID: "a", Origin: "customer", PerspectiveID: "flow", Text: "広くしたい", Priority: "must"}}
	company := []model.BriefItem{{ID: "a", Origin: "company", PerspectiveID: "flow", Text: "広くしたい", Priority: "must"}}
	if !reflect.DeepEqual(neutralItems(customer), neutralItems(company)) {
		t.Fatal("origin must not affect AI input")
	}
}

func TestDiagnose_RulesShowDemeritsForRemovedWall(t *testing.T) {
	before, _, err := BuildModel(twoRooms())
	if err != nil {
		t.Fatal(err)
	}
	removed := interiorWall(t, before)
	after := before
	after.Walls = nil
	for _, w := range before.Walls {
		if w.ID != removed.ID {
			after.Walls = append(after.Walls, w)
		}
	}
	d, err := New(nil).Diagnose(context.Background(), model.Brief{}, before, after)
	if err != nil {
		t.Fatal(err)
	}
	kinds := map[string]int{}
	for _, f := range d.Findings {
		kinds[f.Kind]++
	}
	if d.Mode != "rules" || kinds["merit"] == 0 || kinds["demerit"] == 0 || kinds["check"] == 0 {
		t.Fatalf("unexpected findings: %+v", d.Findings)
	}
}

func TestKeepGrounded_DropsUnknownEvidence(t *testing.T) {
	got, dropped := keepGrounded([]model.Finding{
		{Title: "根拠あり", Evidence: []string{"fact-1", "missing"}},
		{Title: "根拠なし", Evidence: []string{"missing"}},
	}, map[string]bool{"fact-1": true})
	if len(got) != 1 || dropped != 1 || len(got[0].Evidence) != 1 {
		t.Fatalf("unexpected result: %+v dropped=%d", got, dropped)
	}
}

func TestSanitizeOps_RejectsExteriorWall(t *testing.T) {
	m, _, err := BuildModel(twoRooms())
	if err != nil {
		t.Fatal(err)
	}
	ops := []model.PlanOp{{Type: "remove_wall", TargetID: interiorWall(t, m).ID}}
	for _, w := range m.Walls {
		if w.Exterior {
			ops = append(ops, model.PlanOp{Type: "remove_wall", TargetID: w.ID})
			break
		}
	}
	kept, dropped := sanitizeOps(ops, model.Brief{}, m)
	if len(kept) != 1 || dropped != 1 {
		t.Fatalf("kept=%d dropped=%d", len(kept), dropped)
	}
}

func TestSolarHouse_NeedsNoFloorPlanOrAI(t *testing.T) {
	house := func(solar bool) model.BuildingModel {
		return model.BuildingModel{
			SchemaVersion: "1.0", Unit: "mm",
			Floor:    model.Floor{ID: "floor-1", CeilingHeight: 2400, Outline: []model.Point2D{{0, 0}, {9100, 0}, {9100, 6370}, {0, 6370}}},
			Exterior: &model.Exterior{Stories: 2, RoofType: "gable", RoofFacing: "south", Solar: solar},
		}
	}
	if v := model.Validate(house(true)); !v.Valid {
		t.Fatalf("house without rooms must be valid: %+v", v.Errors)
	}
	bad := house(true)
	bad.Exterior.RoofType = "dome"
	if model.Validate(bad).Valid {
		t.Fatal("unknown roof type must be rejected")
	}
	for _, had := range []bool{false, true} {
		p, err := New(nil).Plan(context.Background(), model.Brief{}, house(had))
		want := map[bool]string{false: "add_solar", true: "remove_solar"}[had]
		if err != nil || len(p.Ops) != 1 || p.Ops[0].Type != want {
			t.Fatalf("had=%v plan=%+v err=%v", had, p, err)
		}
		d, err := New(nil).Diagnose(context.Background(), model.Brief{}, house(had), house(!had))
		if err != nil {
			t.Fatal(err)
		}
		kinds := map[string]int{}
		for _, f := range d.Findings {
			kinds[f.Kind]++
		}
		if len(d.Facts) != 3 || kinds["merit"] == 0 || kinds["demerit"] == 0 || kinds["check"] == 0 {
			t.Fatalf("unexpected diagnosis: %+v", d)
		}
	}
}
