// Package claude is a minimal client for the Claude Messages API.
package claude

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

const (
	endpoint     = "https://api.anthropic.com/v1/messages"
	defaultModel = "claude-opus-5-6"
)

type Client struct {
	apiKey string
	model  string
	http   *http.Client
}

// New returns nil when no API key is configured.
func New(apiKey, model string) *Client {
	if apiKey == "" {
		return nil
	}
	if model == "" {
		model = defaultModel
	}
	return &Client{apiKey: apiKey, model: model, http: &http.Client{Timeout: 3 * time.Minute}}
}

// JSON asks for a response matching schema and decodes it into out.
func (c *Client) JSON(ctx context.Context, system string, input any, schema map[string]any, out any) error {
	user, err := json.Marshal(input)
	if err != nil {
		return err
	}
	body, err := json.Marshal(map[string]any{
		"model":      c.model,
		"max_tokens": 16000,
		"system":     system,
		"messages":   []map[string]any{{"role": "user", "content": string(user)}},
		"output_config": map[string]any{
			"format": map[string]any{"type": "json_schema", "schema": schema},
		},
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("x-api-key", c.apiKey)
	req.Header.Set("anthropic-version", "2023-06-01")

	res, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("claude request: %w", err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return fmt.Errorf("claude response: %w", err)
	}

	var parsed struct {
		StopReason string `json:"stop_reason"`
		Content    []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
		Error struct {
			Type    string `json:"type"`
			Message string `json:"message"`
		} `json:"error"`
	}
	decodeErr := json.Unmarshal(raw, &parsed)
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("claude HTTP %d: %s: %s", res.StatusCode, parsed.Error.Type, parsed.Error.Message)
	}
	if decodeErr != nil {
		return fmt.Errorf("claude response: %w", decodeErr)
	}
	if parsed.StopReason != "end_turn" {
		return fmt.Errorf("claude stopped early: %s", parsed.StopReason)
	}
	text := ""
	for _, b := range parsed.Content {
		if b.Type == "text" {
			text += b.Text
		}
	}
	if text == "" {
		return errors.New("claude returned no text")
	}
	if err := json.Unmarshal([]byte(text), out); err != nil {
		return fmt.Errorf("claude returned invalid JSON: %w", err)
	}
	return nil
}
