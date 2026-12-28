package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"familyhouse3dmock/backend/internal/assist"
	"familyhouse3dmock/backend/internal/model"
	"familyhouse3dmock/backend/internal/store"
)

func decode(w http.ResponseWriter, r *http.Request, out any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20)).Decode(out); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "JSONの解析に失敗しました"})
		return false
	}
	return true
}

func (s *Server) fail(w http.ResponseWriter, err error) {
	var input assist.ErrInput
	switch {
	case errors.As(err, &input):
		writeJSON(w, http.StatusUnprocessableEntity, map[string]string{"error": input.Msg})
	case errors.Is(err, store.ErrNotFound):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "対象が見つかりません"})
	default:
		s.log.Error("request failed", "error", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "内部エラー"})
	}
}

// failAI reports an AI failure instead of silently switching to the rule-based result.
func (s *Server) failAI(w http.ResponseWriter, err error) {
	var input assist.ErrInput
	if errors.As(err, &input) {
		s.fail(w, err)
		return
	}
	s.log.Error("ai request failed", "error", err)
	writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Claude APIの呼び出しに失敗しました。時間をおいて再実行してください（詳細はサーバーのログ）"})
}

func findRevision(p model.Project, id string) *model.Revision {
	for i := range p.Revisions {
		if id != "" && p.Revisions[i].ID == id {
			return &p.Revisions[i]
		}
	}
	return nil
}

func (s *Server) handlePerspectives(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"perspectives": assist.Perspectives})
}

func (s *Server) handleCreateProject(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name string `json:"name"`
	}
	if !decode(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		s.fail(w, assist.ErrInput{Msg: "案件名を入力してください"})
		return
	}
	p, err := s.store.CreateProject(name)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

func (s *Server) handleSaveBrief(w http.ResponseWriter, r *http.Request) {
	var brief model.Brief
	if !decode(w, r, &brief) {
		return
	}
	for _, it := range brief.Items {
		if it.ID == "" || strings.TrimSpace(it.Text) == "" || (it.Origin != "customer" && it.Origin != "company") {
			s.fail(w, assist.ErrInput{Msg: "要望・提案の内容が不足しています"})
			return
		}
	}
	saved, err := s.store.SaveBrief(r.PathValue("projectId"), brief)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, saved)
}

func (s *Server) handleLayout(w http.ResponseWriter, r *http.Request) {
	var req assist.LayoutRequest
	if !decode(w, r, &req) {
		return
	}
	draft, err := s.assist.Layout(r.Context(), req)
	if err != nil {
		s.failAI(w, err)
		return
	}
	writeJSON(w, http.StatusOK, draft)
}

func (s *Server) handleSuggest(w http.ResponseWriter, r *http.Request) {
	p, err := s.store.GetProject(r.PathValue("projectId"))
	if err != nil {
		s.fail(w, err)
		return
	}
	var existing *model.BuildingModel
	if rev := findRevision(p, p.LatestExistingRevisionID); rev != nil {
		existing = &rev.Model
	}
	out, err := s.assist.Suggest(r.Context(), p.Brief, existing)
	if err != nil {
		s.failAI(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handlePlan(w http.ResponseWriter, r *http.Request) {
	p, err := s.store.GetProject(r.PathValue("projectId"))
	if err != nil {
		s.fail(w, err)
		return
	}
	existing := findRevision(p, p.LatestExistingRevisionID)
	if existing == nil {
		s.fail(w, assist.ErrInput{Msg: "先に現況を保存してください"})
		return
	}
	out, err := s.assist.Plan(r.Context(), p.Brief, existing.Model)
	if err != nil {
		s.failAI(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleDiagnose(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("projectId")
	p, err := s.store.GetProject(id)
	if err != nil {
		s.fail(w, err)
		return
	}
	proposal := findRevision(p, p.LatestProposalRevisionID)
	if proposal == nil {
		s.fail(w, assist.ErrInput{Msg: "先に改修案を保存してください"})
		return
	}
	existing := findRevision(p, proposal.BaseExistingRevisionID)
	if existing == nil {
		s.fail(w, assist.ErrInput{Msg: "比較元の現況が見つかりません"})
		return
	}
	d, err := s.assist.Diagnose(r.Context(), p.Brief, existing.Model, proposal.Model)
	if err != nil {
		s.failAI(w, err)
		return
	}
	d.RevisionID = proposal.ID
	saved, err := s.store.AddDiagnosis(id, d)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, saved)
}

func (s *Server) handleReviewDiagnosis(w http.ResponseWriter, r *http.Request) {
	id, diagnosisID := r.PathValue("projectId"), r.PathValue("diagnosisId")
	var req struct {
		Findings []model.Finding `json:"findings"`
	}
	if !decode(w, r, &req) {
		return
	}
	p, err := s.store.GetProject(id)
	if err != nil {
		s.fail(w, err)
		return
	}
	// Use the stored kind so that a client cannot skip the reason requirement.
	kinds := map[string]string{}
	for _, d := range p.Diagnoses {
		if d.ID == diagnosisID {
			for _, f := range d.Findings {
				kinds[f.ID] = f.Kind
			}
		}
	}
	for _, f := range req.Findings {
		if !f.Visible && kinds[f.ID] != "merit" && strings.TrimSpace(f.StaffNote) == "" {
			s.fail(w, assist.ErrInput{Msg: "デメリットや要確認事項を非表示にする場合は、理由を入力してください"})
			return
		}
	}
	d, err := s.store.ReviewDiagnosis(id, diagnosisID, req.Findings)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, d)
}
