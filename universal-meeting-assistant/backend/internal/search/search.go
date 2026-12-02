package search

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type Source struct {
	Title   string `json:"title"`
	URL     string `json:"url"`
	Snippet string `json:"snippet,omitempty"`
}

type Provider interface {
	Name() string
	Search(ctx context.Context, query string) ([]Source, error)
}

type DisabledProvider struct{}

func (DisabledProvider) Name() string { return "disabled" }
func (DisabledProvider) Search(_ context.Context, _ string) ([]Source, error) {
	return nil, nil
}

type WikipediaProvider struct {
	client *http.Client
}

func NewWikipediaProvider(timeout time.Duration) *WikipediaProvider {
	if timeout <= 0 {
		timeout = 4 * time.Second
	}
	return &WikipediaProvider{
		client: &http.Client{Timeout: timeout},
	}
}

func (w *WikipediaProvider) Name() string { return "wikipedia" }

func (w *WikipediaProvider) Search(ctx context.Context, query string) ([]Source, error) {
	clean := strings.TrimSpace(query)
	if clean == "" {
		return nil, nil
	}

	endpoint := "https://en.wikipedia.org/w/api.php?action=opensearch&limit=2&namespace=0&format=json&search=" +
		url.QueryEscape(clean)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "UniversalMeetingAssistant/1.0")

	resp, err := w.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, nil
	}

	var payload []json.RawMessage
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || len(payload) < 4 {
		return nil, nil
	}

	var titles []string
	var urls []string
	_ = json.Unmarshal(payload[1], &titles)
	_ = json.Unmarshal(payload[3], &urls)

	var out []Source
	for i := 0; i < len(titles) && i < len(urls); i++ {
		if strings.HasPrefix(urls[i], "https://") {
			out = append(out, Source{
				Title: titles[i],
				URL:   urls[i],
			})
		}
	}
	return out, nil
}
