package store

import (
	"testing"

	"familyhouse3dmock/backend/internal/model"
)

const fixture = "../../../shared/fixtures/sample-project.json"

func TestInvalidID(t *testing.T) {
	s := &MemoryStore{projects: map[string]*model.Project{}}
	for _, id := range []string{"", "../outside", "a/b", "a\\b", "C:bad", "."} {
		if s.save(&model.Project{ID: id}) == nil {
			t.Fatal(id)
		}
	}
}

func TestProjectSurvivesRestart(t *testing.T) {
	dir := t.TempDir()
	s, err := NewMemoryStoreFromFixture(dir, fixture)
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.CreateProject("テスト案件")
	if err != nil {
		t.Fatal(err)
	}
	brief := model.Brief{Description: "キッチン6畳", Items: []model.BriefItem{{ID: "a", Origin: "customer", Text: "広くしたい"}}}
	saved, err := s.SaveBrief(p.ID, brief)
	if err != nil || saved.Version != 1 {
		t.Fatalf("version=%d err=%v", saved.Version, err)
	}
	if again, _ := s.SaveBrief(p.ID, brief); again.Version != 1 {
		t.Fatalf("unchanged brief must keep its version, got %d", again.Version)
	}

	reopened, err := NewMemoryStoreFromFixture(dir, fixture)
	if err != nil {
		t.Fatal(err)
	}
	got, err := reopened.GetProject(p.ID)
	if err != nil || got.Brief.Description != "キッチン6畳" || len(got.Brief.Items) != 1 {
		t.Fatalf("project was not restored: %+v err=%v", got, err)
	}
}

func TestNewExistingRevisionDetachesOldProposal(t *testing.T) {
	s, err := NewMemoryStoreFromFixture("", fixture)
	if err != nil {
		t.Fatal(err)
	}
	const id = "proj-sample-dk"
	if _, err := s.AddRevision(id, "rev-existing-1", model.Revision{Kind: "existing"}); err != nil {
		t.Fatal(err)
	}
	p, _ := s.GetProject(id)
	if p.LatestProposalRevisionID != "" || len(p.Revisions) != 3 {
		t.Fatalf("old proposal must be kept but detached: %q %d", p.LatestProposalRevisionID, len(p.Revisions))
	}
	if _, err := s.AddRevision(id, "", model.Revision{Kind: "proposal", BaseExistingRevisionID: "rev-existing-1"}); err != ErrConflict {
		t.Fatalf("expected conflict, got %v", err)
	}
}
