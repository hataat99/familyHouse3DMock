package model

// Point2D represents a 2D coordinate in millimeters [x, y].
type Point2D [2]float64

type Floor struct {
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	Elevation     float64   `json:"elevation"`
	CeilingHeight float64   `json:"ceilingHeight"`
	Outline       []Point2D `json:"outline"`
}

type Room struct {
	ID              string    `json:"id"`
	Name            string    `json:"name"`
	Polygon         []Point2D `json:"polygon"`
	FloorMaterialID string    `json:"floorMaterialId"`
	WallMaterialID  string    `json:"wallMaterialId"`
	DimensionSource string    `json:"dimensionSource,omitempty"`
	Confirmed       bool      `json:"confirmed,omitempty"`
}

type Wall struct {
	ID              string  `json:"id"`
	Label           string  `json:"label"`
	Start           Point2D `json:"start"`
	End             Point2D `json:"end"`
	Thickness       float64 `json:"thickness"`
	Height          float64 `json:"height"`
	Exterior        bool    `json:"exterior"`
	DimensionSource string  `json:"dimensionSource,omitempty"`
	Confirmed       bool    `json:"confirmed,omitempty"`
	Note            string  `json:"note,omitempty"`
}

type Opening struct {
	ID         string  `json:"id"`
	Label      string  `json:"label"`
	WallID     string  `json:"wallId"`
	Type       string  `json:"type"` // "window" | "door"
	Offset     float64 `json:"offset"`
	Width      float64 `json:"width"`
	Height     float64 `json:"height"`
	SillHeight float64 `json:"sillHeight"`
}

type Fixture struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Category string  `json:"category"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Width    float64 `json:"width"`
	Depth    float64 `json:"depth"`
	Height   float64 `json:"height"`
	Color    string  `json:"color"`
}

type Material struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Category string `json:"category"` // "floor" | "wall"
	Color    string `json:"color"`
	Pattern  string `json:"pattern"` // "solid" | "wood" | "tile"
}

type BuildingModel struct {
	SchemaVersion string     `json:"schemaVersion"`
	Unit          string     `json:"unit"`
	Floor         Floor      `json:"floor"`
	Rooms         []Room     `json:"rooms"`
	Walls         []Wall     `json:"walls"`
	Openings      []Opening  `json:"openings"`
	Fixtures      []Fixture  `json:"fixtures"`
	Materials     []Material `json:"materials"`
}

type Revision struct {
	ID                     string        `json:"id"`
	ProjectID              string        `json:"projectId"`
	ParentRevisionID       string        `json:"parentRevisionId"`
	BaseExistingRevisionID string        `json:"baseExistingRevisionId"`
	Kind                   string        `json:"kind"` // "existing" | "proposal"
	Label                  string        `json:"label"`
	Summary                string        `json:"summary"`
	CreatedBy              string        `json:"createdBy"`
	CreatedAt              string        `json:"createdAt"`
	Model                  BuildingModel `json:"model"`
}

type Viewpoint struct {
	ID             string     `json:"id"`
	Name           string     `json:"name"`
	CameraPosition [3]float64 `json:"cameraPosition"`
	Target         [3]float64 `json:"target"`
	FOV            float64    `json:"fov"`
	LowWallMode    bool       `json:"lowWallMode"`
}

type Project struct {
	ID                       string      `json:"id"`
	Name                     string      `json:"name"`
	UpdatedAt                string      `json:"updatedAt"`
	LatestExistingRevisionID string      `json:"latestExistingRevisionId"`
	LatestProposalRevisionID string      `json:"latestProposalRevisionId"`
	Revisions                []Revision  `json:"revisions"`
	Viewpoints               []Viewpoint `json:"viewpoints"`
}

type ProjectSummary struct {
	ID                       string `json:"id"`
	Name                     string `json:"name"`
	UpdatedAt                string `json:"updatedAt"`
	LatestExistingRevisionID string `json:"latestExistingRevisionId"`
	LatestProposalRevisionID string `json:"latestProposalRevisionId"`
	RevisionCount            int    `json:"revisionCount"`
}

type ValidationIssue struct {
	Code    string `json:"code"`
	Target  string `json:"target,omitempty"`
	Message string `json:"message"`
}

type ValidationResult struct {
	Valid  bool              `json:"valid"`
	Errors []ValidationIssue `json:"errors"`
}
