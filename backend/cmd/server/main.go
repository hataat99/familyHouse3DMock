package main

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"familyhouse3dmock/backend/internal/assist"
	"familyhouse3dmock/backend/internal/claude"
	"familyhouse3dmock/backend/internal/model"
	"familyhouse3dmock/backend/internal/store"
)

type Server struct {
	store  store.Store
	assist *assist.Assistant
	log    *slog.Logger
}

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))

	fixturePath := os.Getenv("SAMPLE_FIXTURE_PATH")
	dataDir := os.Getenv("DATA_DIR")
	if dataDir == "" {
		dataDir = "data"
	}
	mem, err := store.NewMemoryStoreFromFixture(
		dataDir,
		fixturePath,
		"../shared/fixtures/sample-project.json",
		"shared/fixtures/sample-project.json",
	)
	if err != nil {
		logger.Error("failed to initialize store", "error", err)
		os.Exit(1)
	}

	// A key piped into Secret Manager from PowerShell ends with a newline.
	ai := claude.New(strings.TrimSpace(os.Getenv("ANTHROPIC_API_KEY")), os.Getenv("ANTHROPIC_MODEL"))
	srv := &Server{store: mem, assist: assist.New(ai), log: logger}
	handler, addr, err := secureHandler(srv)
	if err != nil {
		logger.Error("security configuration", "error", err)
		os.Exit(1)
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	server := &http.Server{Addr: addr + ":" + port, Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	logger.Info("backend server listening", "addr", server.Addr)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		logger.Error("server exited", "error", err)
		os.Exit(1)
	}
}

func (srv *Server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", srv.handleHealth)
	mux.HandleFunc("GET /api/projects", srv.handleListProjects)
	mux.HandleFunc("GET /api/projects/{projectId}", srv.handleGetProject)
	mux.HandleFunc("POST /api/projects/{projectId}/revisions", srv.handleCreateRevision)
	mux.HandleFunc("POST /api/projects/{projectId}/viewpoints", srv.handleCreateViewpoint)
	mux.HandleFunc("POST /api/validate", srv.handleValidate)
	mux.HandleFunc("GET /api/perspectives", srv.handlePerspectives)
	mux.HandleFunc("POST /api/projects", srv.handleCreateProject)
	mux.HandleFunc("PUT /api/projects/{projectId}/brief", srv.handleSaveBrief)
	mux.HandleFunc("POST /api/layout", srv.handleLayout)
	mux.HandleFunc("POST /api/projects/{projectId}/suggestions", srv.handleSuggest)
	mux.HandleFunc("POST /api/projects/{projectId}/plan", srv.handlePlan)
	mux.HandleFunc("POST /api/projects/{projectId}/diagnoses", srv.handleDiagnose)
	mux.HandleFunc("PUT /api/projects/{projectId}/diagnoses/{diagnosisId}/review", srv.handleReviewDiagnosis)

	return mux
}

// handleHealth also reports whether a Claude API key is configured.
func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "ai": s.assist.Enabled()})
}

func (s *Server) handleListProjects(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"projects": s.store.ListProjects()})
}

func (s *Server) handleGetProject(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("projectId")
	proj, err := s.store.GetProject(id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "案件が見つかりません"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "内部エラー"})
		return
	}
	writeJSON(w, http.StatusOK, proj)
}

type createRevisionRequest struct {
	BaseRevisionID         string              `json:"baseRevisionId"`
	BaseExistingRevisionID string              `json:"baseExistingRevisionId"`
	Kind                   string              `json:"kind"`
	Label                  string              `json:"label"`
	Summary                string              `json:"summary"`
	Model                  model.BuildingModel `json:"model"`
	Ops                    []model.PlanOp      `json:"ops"`
}

func (s *Server) handleCreateRevision(w http.ResponseWriter, r *http.Request) {
	projectID := r.PathValue("projectId")
	var req createRevisionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "JSONの解析に失敗しました"})
		return
	}
	if req.Kind != "existing" && req.Kind != "proposal" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "kind は existing または proposal である必要があります"})
		return
	}

	validation := model.Validate(req.Model)
	if !validation.Valid {
		writeJSON(w, http.StatusUnprocessableEntity, validation)
		return
	}

	rev, err := s.store.AddRevision(projectID, req.BaseRevisionID, model.Revision{
		ParentRevisionID:       req.BaseRevisionID,
		BaseExistingRevisionID: req.BaseExistingRevisionID,
		Kind:                   req.Kind,
		Label:                  req.Label,
		Summary:                req.Summary,
		Model:                  req.Model,
		Ops:                    req.Ops,
	})
	if err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "案件が見つかりません"})
		case errors.Is(err, store.ErrConflict):
			writeJSON(w, http.StatusConflict, map[string]string{"error": "元の版が更新されています。最新データを再読み込みしてください"})
		default:
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "内部エラー"})
		}
		return
	}
	writeJSON(w, http.StatusCreated, rev)
}

func (s *Server) handleCreateViewpoint(w http.ResponseWriter, r *http.Request) {
	projectID := r.PathValue("projectId")
	var vp model.Viewpoint
	if err := json.NewDecoder(r.Body).Decode(&vp); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "JSONの解析に失敗しました"})
		return
	}
	if strings.TrimSpace(vp.Name) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "視点名は必須です"})
		return
	}
	if vp.FOV <= 0 {
		vp.FOV = 42
	}

	saved, err := s.store.AddViewpoint(projectID, vp)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "案件が見つかりません"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "内部エラー"})
		return
	}
	writeJSON(w, http.StatusCreated, saved)
}

func (s *Server) handleValidate(w http.ResponseWriter, r *http.Request) {
	var m model.BuildingModel
	if err := json.NewDecoder(r.Body).Decode(&m); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "JSONの解析に失敗しました"})
		return
	}
	writeJSON(w, http.StatusOK, model.Validate(m))
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin == "http://localhost:5173" || origin == "http://127.0.0.1:5173" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
