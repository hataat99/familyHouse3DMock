package model

import "testing"

func validSampleModel() BuildingModel {
	return BuildingModel{
		SchemaVersion: "1.0",
		Unit:          "mm",
		Floor: Floor{
			ID:            "floor-1",
			Name:          "1F",
			CeilingHeight: 2400,
			Outline:       []Point2D{{0, 0}, {3000, 0}, {3000, 3000}, {0, 3000}},
		},
		Materials: []Material{
			{ID: "wood", Name: "Oak", Category: "floor", Color: "#DEC39E", Pattern: "wood"},
			{ID: "white", Name: "White", Category: "wall", Color: "#FFFFFF", Pattern: "solid"},
		},
		Rooms: []Room{
			{
				ID:              "r1",
				Name:            "DK",
				Polygon:         []Point2D{{0, 0}, {3000, 0}, {3000, 3000}, {0, 3000}},
				FloorMaterialID: "wood",
				WallMaterialID:  "white",
			},
		},
		Walls: []Wall{
			{ID: "w1", Label: "北壁", Start: Point2D{0, 3000}, End: Point2D{3000, 3000}, Thickness: 120, Height: 2400, Exterior: true},
		},
		Openings: []Opening{
			{ID: "o1", Label: "窓", WallID: "w1", Type: "window", Offset: 500, Width: 1000, Height: 900, SillHeight: 1000},
		},
		Fixtures: []Fixture{
			{ID: "f1", Name: "テーブル", Category: "table", X: 500, Y: 500, Width: 1200, Depth: 800, Height: 720, Color: "#B08968"},
		},
	}
}

func TestValidate_Valid(t *testing.T) {
	res := Validate(validSampleModel())
	if !res.Valid {
		t.Fatalf("expected valid model, got errors: %+v", res.Errors)
	}
}

func TestValidate_OpeningOverlap(t *testing.T) {
	m := validSampleModel()
	m.Openings = append(m.Openings, Opening{
		ID: "o2", Label: "重複窓", WallID: "w1", Type: "window", Offset: 1000, Width: 800, Height: 900, SillHeight: 1000,
	})
	res := Validate(m)
	if res.Valid {
		t.Fatal("expected invalid model for overlapping openings")
	}
}

func TestValidate_OpeningOutOfWall(t *testing.T) {
	m := validSampleModel()
	m.Openings[0].Offset = 2500
	res := Validate(m)
	if res.Valid {
		t.Fatal("expected invalid model for opening exceeding wall length")
	}
}

func TestValidate_MissingWallReference(t *testing.T) {
	m := validSampleModel()
	m.Openings[0].WallID = "wall-missing"
	res := Validate(m)
	if res.Valid {
		t.Fatal("expected invalid model for missing wall reference")
	}
}
