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

// Exterior describes the whole house for roof work such as solar panels.
// When it is set, the floor plan is not used and may be empty.
type Exterior struct {
	Stories    int    `json:"stories"`
	RoofType   string `json:"roofType"`   // gable | hip | shed | flat
	RoofFacing string `json:"roofFacing"` // south | east | west
	Solar      bool   `json:"solar"`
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
	Exterior      *Exterior  `json:"exterior,omitempty"`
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
	Ops                    []PlanOp      `json:"ops,omitempty"` // 現況からの変更内容（改修案のみ）
}

// PlanOp is one change applied to the existing model to build a proposal.
type PlanOp struct {
	ID           string   `json:"id"`
	Type         string   `json:"type"` // remove_wall | set_floor | add_fixture | remove_fixture | move_fixture | add_solar | remove_solar
	TargetID     string   `json:"targetId"`
	MaterialID   string   `json:"materialId"`
	Category     string   `json:"category"`
	Name         string   `json:"name"`
	X            float64  `json:"x"`
	Y            float64  `json:"y"`
	Width        float64  `json:"width"`
	Depth        float64  `json:"depth"`
	Height       float64  `json:"height"`
	Reason       string   `json:"reason"`
	BriefItemIDs []string `json:"briefItemIds"`
}

// BriefItem is a customer request or a company proposal.
type BriefItem struct {
	ID            string `json:"id"`
	Origin        string `json:"origin"` // customer | company
	PerspectiveID string `json:"perspectiveId"`
	Text          string `json:"text"`
	Priority      string `json:"priority"` // must | want
}

type Brief struct {
	Version     int               `json:"version"`
	Description string            `json:"description"`
	Items       []BriefItem       `json:"items"`
	Decisions   map[string]string `json:"decisions"` // perspectiveId -> adopted | excluded | later
}

// Fact is a value computed by the program, never by the AI.
type Fact struct {
	ID        string   `json:"id"`
	Label     string   `json:"label"`
	Value     string   `json:"value"`
	TargetIDs []string `json:"targetIds"`
}

type Finding struct {
	ID             string   `json:"id"`
	Kind           string   `json:"kind"` // merit | demerit | check
	PerspectiveID  string   `json:"perspectiveId"`
	Title          string   `json:"title"`
	Detail         string   `json:"detail"`
	Premise        string   `json:"premise"`
	Countermeasure string   `json:"countermeasure"`
	Confidence     string   `json:"confidence"` // high | medium | low
	Evidence       []string `json:"evidence"`
	Visible        bool     `json:"visible"`
	StaffNote      string   `json:"staffNote"`
}

type Diagnosis struct {
	ID           string    `json:"id"`
	RevisionID   string    `json:"revisionId"`
	BriefVersion int       `json:"briefVersion"`
	Mode         string    `json:"mode"` // ai | rules
	CreatedAt    string    `json:"createdAt"`
	Scope        string    `json:"scope"`
	Facts        []Fact    `json:"facts"`
	Findings     []Finding `json:"findings"`
	Reviewed     bool      `json:"reviewed"`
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
	Brief                    Brief       `json:"brief"`
	Diagnoses                []Diagnosis `json:"diagnoses"`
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
