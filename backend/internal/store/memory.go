package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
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
	CreateProject(name string) (model.Project, error)
	GetProject(id string) (model.Project, error)
	AddRevision(projectID, baseRevisionID string, rev model.Revision) (model.Revision, error)
	AddViewpoint(projectID string, vp model.Viewpoint) (model.Viewpoint, error)
	SaveBrief(projectID string, brief model.Brief) (model.Brief, error)
	AddDiagnosis(projectID string, d model.Diagnosis) (model.Diagnosis, error)
	ReviewDiagnosis(projectID, diagnosisID string, findings []model.Finding) (model.Diagnosis, error)
}

// MemoryStore keeps projects in memory and, when dataDir is set, mirrors each
// project to one JSON file so that input survives a restart.
type MemoryStore struct {
	persist  func(*model.Project) error
	mu       sync.RWMutex
	projects map[string]*model.Project
	dataDir  string
}

func NewMemoryStoreFromFixture(dataDir string, paths ...string) (*MemoryStore, error) {
	var data []byte
	err := errors.New("no fixture path given")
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

	s := &MemoryStore{projects: map[string]*model.Project{}, dataDir: dataDir}
	if err := s.load(data); err != nil {
		return nil, fmt.Errorf("failed to unmarshal sample fixture: %w", err)
	}
	if dataDir == "" {
		return s, nil
	}

	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, fmt.Errorf("failed to create data dir: %w", err)
	}
	files, err := filepath.Glob(filepath.Join(dataDir, "*.json"))
	if err != nil {
		return nil, err
	}
	for _, f := range files {
		raw, err := os.ReadFile(f)
		if err != nil {
			return nil, fmt.Errorf("failed to read %s: %w", f, err)
		}
		if err := s.load(raw); err != nil {
			return nil, fmt.Errorf("failed to parse %s: %w", f, err)
		}
	}
	return s, nil
}

var projectIDPattern = regexp.MustCompile("^[A-Za-z0-9_-]{1,128}$")

func validID(id string) bool {
	return projectIDPattern.MatchString(id) && filepath.IsLocal(id+".json")
}

func (s *MemoryStore) load(data []byte) error {
	var p model.Project
	if err := json.Unmarshal(data, &p); err != nil {
		return err
	}
	if !validID(p.ID) {
		return errors.New("invalid project id")
	}
	normalize(&p)
	s.projects[p.ID] = &p
	return nil
}

// normalize replaces nil collections so that JSON output uses [] and {}.
func normalize(p *model.Project) {
	if p.Revisions == nil {
		p.Revisions = []model.Revision{}
	}
	if p.Viewpoints == nil {
		p.Viewpoints = []model.Viewpoint{}
	}
	if p.Diagnoses == nil {
		p.Diagnoses = []model.Diagnosis{}
	}
	if p.Brief.Items == nil {
		p.Brief.Items = []model.BriefItem{}
	}
	if p.Brief.Decisions == nil {
		p.Brief.Decisions = map[string]string{}
	}
}

func clone(p *model.Project) model.Project {
	cp := *p
	cp.Revisions = append([]model.Revision{}, p.Revisions...)
	cp.Viewpoints = append([]model.Viewpoint{}, p.Viewpoints...)
	cp.Diagnoses = append([]model.Diagnosis{}, p.Diagnoses...)
	return cp
}

func (s *MemoryStore) save(p *model.Project) error {
	if !validID(p.ID) {
		return errors.New("invalid project id")
	}
	if s.persist != nil {
		return s.persist(p)
	}
	if s.dataDir == "" {
		return nil
	}
	data, err := json.MarshalIndent(p, "", "  ")
	if err != nil {
		return err
	}
	path := filepath.Join(s.dataDir, p.ID+".json")
	f, err := os.CreateTemp(s.dataDir, "project-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), path)
}

// update applies fn to a copy and publishes it only after it has been saved.
func (s *MemoryStore) update(id string, fn func(p *model.Project) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	p, ok := s.projects[id]
	if !ok {
		return ErrNotFound
	}
	cp := clone(p)
	if err := fn(&cp); err != nil {
		return err
	}
	cp.UpdatedAt = time.Now().Format(time.RFC3339)
	normalize(&cp)
	if err := s.save(&cp); err != nil {
		return err
	}
	s.projects[id] = &cp
	return nil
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
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt > out[j].UpdatedAt })
	return out
}

func (s *MemoryStore) CreateProject(name string) (model.Project, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now()
	p := model.Project{
		ID:        fmt.Sprintf("proj-%d", now.UnixNano()),
		Name:      name,
		UpdatedAt: now.Format(time.RFC3339),
	}
	normalize(&p)
	if err := s.save(&p); err != nil {
		return model.Project{}, err
	}
	s.projects[p.ID] = &p
	return clone(&p), nil
}

func (s *MemoryStore) GetProject(id string) (model.Project, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	p, ok := s.projects[id]
	if !ok {
		return model.Project{}, ErrNotFound
	}
	return clone(p), nil
}

func (s *MemoryStore) AddRevision(projectID, baseRevisionID string, rev model.Revision) (model.Revision, error) {
	err := s.update(projectID, func(p *model.Project) error {
		expected := p.LatestProposalRevisionID
		if rev.Kind == "existing" {
			expected = p.LatestExistingRevisionID
		}
		if baseRevisionID != "" && expected != "" && baseRevisionID != expected {
			return ErrConflict
		}
		if rev.Kind == "proposal" && rev.BaseExistingRevisionID != p.LatestExistingRevisionID {
			return ErrConflict
		}

		now := time.Now()
		rev.ID = fmt.Sprintf("rev-%s-%d", rev.Kind, now.UnixNano())
		rev.ProjectID = projectID
		rev.CreatedAt = now.Format(time.RFC3339)
		if rev.CreatedBy == "" {
			rev.CreatedBy = "local-user"
		}
		p.Revisions = append(p.Revisions, rev)
		if rev.Kind == "existing" {
			p.LatestExistingRevisionID = rev.ID
			// 以前の改修案は別の現況を前提にしているため、最新扱いから外す（版は残す）。
			p.LatestProposalRevisionID = ""
		} else {
			p.LatestProposalRevisionID = rev.ID
		}
		return nil
	})
	return rev, err
}

func (s *MemoryStore) AddViewpoint(projectID string, vp model.Viewpoint) (model.Viewpoint, error) {
	err := s.update(projectID, func(p *model.Project) error {
		if vp.ID == "" {
			vp.ID = fmt.Sprintf("vp-%d", time.Now().UnixNano())
		}
		p.Viewpoints = append(p.Viewpoints, vp)
		return nil
	})
	return vp, err
}

// SaveBrief bumps the version only when the content actually changed.
func (s *MemoryStore) SaveBrief(projectID string, brief model.Brief) (model.Brief, error) {
	if brief.Items == nil {
		brief.Items = []model.BriefItem{}
	}
	if brief.Decisions == nil {
		brief.Decisions = map[string]string{}
	}
	err := s.update(projectID, func(p *model.Project) error {
		brief.Version = p.Brief.Version
		if !reflect.DeepEqual(brief, p.Brief) {
			brief.Version++
		}
		p.Brief = brief
		return nil
	})
	return brief, err
}

func (s *MemoryStore) AddDiagnosis(projectID string, d model.Diagnosis) (model.Diagnosis, error) {
	err := s.update(projectID, func(p *model.Project) error {
		now := time.Now()
		d.ID = fmt.Sprintf("diag-%d", now.UnixNano())
		d.CreatedAt = now.Format(time.RFC3339)
		p.Diagnoses = append(p.Diagnoses, d)
		return nil
	})
	return d, err
}

// ReviewDiagnosis updates only visibility and staff notes; the original text is kept.
func (s *MemoryStore) ReviewDiagnosis(projectID, diagnosisID string, findings []model.Finding) (model.Diagnosis, error) {
	var out model.Diagnosis
	err := s.update(projectID, func(p *model.Project) error {
		for i := range p.Diagnoses {
			if p.Diagnoses[i].ID != diagnosisID {
				continue
			}
			byID := map[string]model.Finding{}
			for _, f := range findings {
				byID[f.ID] = f
			}
			updated := append([]model.Finding{}, p.Diagnoses[i].Findings...)
			for k := range updated {
				if f, ok := byID[updated[k].ID]; ok {
					updated[k].Visible = f.Visible
					updated[k].StaffNote = f.StaffNote
				}
			}
			p.Diagnoses[i].Findings = updated
			p.Diagnoses[i].Reviewed = true
			out = p.Diagnoses[i]
			return nil
		}
		return ErrNotFound
	})
	return out, err
}
