package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"sync"
	"time"

	"familyhouse3dmock/backend/internal/model"
)

var (
	ErrNotFound = errors.New("not found")
	ErrConflict = errors.New("base revision conflict")
)

type Store interface {
	ListProjects() []model.ProjectSummary
	GetProject(id string) (model.Project, error)
	AddRevision(projectID, baseRevisionID string, rev model.Revision) (model.Revision, error)
	AddViewpoint(projectID string, vp model.Viewpoint) (model.Viewpoint, error)
}

type MemoryStore struct {
	mu       sync.RWMutex
	projects map[string]*model.Project
}

func NewMemoryStoreFromFixture(paths ...string) (*MemoryStore, error) {
	var data []byte
	var err error
	for _, p := range paths {
		if p == "" {
			continue
		}
		data, err = os.ReadFile(p)
		if err == nil {
			break
		}
	}
	if err != nil {
		return nil, fmt.Errorf("failed to read sample fixture: %w", err)
	}

	var proj model.Project
	if err := json.Unmarshal(data, &proj); err != nil {
		return nil, fmt.Errorf("failed to unmarshal sample fixture: %w", err)
	}

	return &MemoryStore{
		projects: map[string]*model.Project{
			proj.ID: &proj,
		},
	}, nil
}

func (s *MemoryStore) ListProjects() []model.ProjectSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()

	out := make([]model.ProjectSummary, 0, len(s.projects))
	for _, p := range s.projects {
		out = append(out, model.ProjectSummary{
			ID:                       p.ID,
			Name:                     p.Name,
			UpdatedAt:                p.UpdatedAt,
			LatestExistingRevisionID: p.LatestExistingRevisionID,
			LatestProposalRevisionID: p.LatestProposalRevisionID,
			RevisionCount:            len(p.Revisions),
		})
	}
	return out
}

func (s *MemoryStore) GetProject(id string) (model.Project, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	p, ok := s.projects[id]
	if !ok {
		return model.Project{}, ErrNotFound
	}
	cp := *p
	cp.Revisions = append([]model.Revision(nil), p.Revisions...)
	cp.Viewpoints = append([]model.Viewpoint(nil), p.Viewpoints...)
	return cp, nil
}

func (s *MemoryStore) AddRevision(projectID, baseRevisionID string, rev model.Revision) (model.Revision, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	p, ok := s.projects[projectID]
	if !ok {
		return model.Revision{}, ErrNotFound
	}

	expected := p.LatestProposalRevisionID
	if rev.Kind == "existing" {
		expected = p.LatestExistingRevisionID
	}
	if baseRevisionID != "" && expected != "" && baseRevisionID != expected {
		return model.Revision{}, ErrConflict
	}

	now := time.Now().Format(time.RFC3339)
	rev.ID = fmt.Sprintf("rev-%s-%d", rev.Kind, time.Now().UnixMilli())
	rev.ProjectID = projectID
	rev.CreatedAt = now
	if rev.CreatedBy == "" {
		rev.CreatedBy = "local-user"
	}

	p.Revisions = append(p.Revisions, rev)
	p.UpdatedAt = now
	if rev.Kind == "existing" {
		p.LatestExistingRevisionID = rev.ID
	} else {
		p.LatestProposalRevisionID = rev.ID
	}
	return rev, nil
}

func (s *MemoryStore) AddViewpoint(projectID string, vp model.Viewpoint) (model.Viewpoint, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	p, ok := s.projects[projectID]
	if !ok {
		return model.Viewpoint{}, ErrNotFound
	}

	if vp.ID == "" {
		vp.ID = fmt.Sprintf("vp-%d", time.Now().UnixMilli())
	}
	p.Viewpoints = append(p.Viewpoints, vp)
	p.UpdatedAt = time.Now().Format(time.RFC3339)
	return vp, nil
}
