package store

import (
	"cloud.google.com/go/firestore"
	"context"
	"encoding/json"
	"errors"
	"familyhouse3dmock/backend/internal/model"
)

// OpenWorkspace loads only this user's documents. A request writes at most one project.
func OpenWorkspace(ctx context.Context, db *firestore.Client, user string) (*MemoryStore, error) {
	col := db.Collection("staff").Doc(user).Collection("projects")
	docs, err := col.Documents(ctx).GetAll()
	if err != nil {
		return nil, err
	}
	s := &MemoryStore{projects: map[string]*model.Project{}}
	versions := map[string]*firestore.DocumentSnapshot{}
	for _, doc := range docs {
		data, ok := doc.Data()["model"].([]byte)
		if !ok {
			return nil, errors.New("invalid project document")
		}
		if err := s.load(data); err != nil {
			return nil, err
		}
		if s.projects[doc.Ref.ID] == nil {
			return nil, errors.New("project id mismatch")
		}
		versions[doc.Ref.ID] = doc
	}
	s.persist = func(p *model.Project) error {
		data, err := json.Marshal(p)
		if err != nil {
			return err
		}
		if old := versions[p.ID]; old != nil {
			_, err = old.Ref.Update(ctx, []firestore.Update{{Path: "model", Value: data}}, firestore.LastUpdateTime(old.UpdateTime))
		} else {
			_, err = col.Doc(p.ID).Create(ctx, map[string]any{"model": data})
		}
		return err
	}
	return s, nil
}
