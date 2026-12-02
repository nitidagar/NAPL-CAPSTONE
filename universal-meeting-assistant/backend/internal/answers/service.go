package answers

import (
	"context"
	"strings"
	"time"

	"github.com/universal-meeting-assistant/backend/internal/providers"
	"github.com/universal-meeting-assistant/backend/internal/search"
)

type Request struct {
	SessionID      string `json:"sessionId"`
	Platform       string `json:"platform"`
	Question       string `json:"question"`
	Context        string `json:"context"`
	PreviousAnswer string `json:"previousAnswer"`
	Language       string `json:"language"`
	AnswerLength   string `json:"answerLength"`
	AnswerStyle    string `json:"answerStyle"`
	EnableSearch   bool   `json:"enableSearch"`
	AIProvider     string `json:"aiProvider"`
	AIModel        string `json:"aiModel"`
	SaveHistory    bool   `json:"saveHistory"`
}

type Response struct {
	Answer          string          `json:"answer"`
	Provider        string          `json:"provider"`
	IsDemo          bool            `json:"isDemo"`
	UncertaintyNote string          `json:"uncertaintyNote,omitempty"`
	Sources         []search.Source `json:"sources"`
	GeneratedAt     time.Time       `json:"generatedAt"`
}

type Service struct {
	providers map[string]providers.AIProvider
	search    search.Provider
}

func NewService(registry map[string]providers.AIProvider, searchProvider search.Provider) *Service {
	return &Service{
		providers: registry,
		search:    searchProvider,
	}
}

func (s *Service) Generate(ctx context.Context, req Request) (Response, error) {
	var sources []search.Source
	var snippets string

	if req.EnableSearch && s.search != nil {
		searchCtx, cancel := context.WithTimeout(ctx, 4*time.Second)
		found, err := s.search.Search(searchCtx, req.Question)
		cancel()
		if err == nil && len(found) > 0 {
			sources = found
			var lines []string
			for _, src := range found {
				lines = append(lines, src.Title+" ("+src.URL+")")
			}
			snippets = strings.Join(lines, "\n")
		}
	}

	providerName := strings.ToLower(strings.TrimSpace(req.AIProvider))
	if providerName == "" {
		providerName = "demo"
	}

	provider, ok := s.providers[providerName]
	if !ok {
		provider = s.providers["demo"]
	}

	out, err := provider.Generate(ctx, providers.GenerateInput{
		Question:        req.Question,
		Context:         req.Context,
		PreviousAnswer:  req.PreviousAnswer,
		Language:        req.Language,
		AnswerLength:    req.AnswerLength,
		AnswerStyle:     req.AnswerStyle,
		Model:           req.AIModel,
		FactualSnippets: snippets,
	})
	if err != nil {
		// Graceful fallback to clearly labelled demo mode if live provider fails or key is missing
		demoOut, _ := s.providers["demo"].Generate(ctx, providers.GenerateInput{
			Question:       req.Question,
			Context:        req.Context,
			PreviousAnswer: req.PreviousAnswer,
			Language:       req.Language,
			AnswerLength:   req.AnswerLength,
			AnswerStyle:    req.AnswerStyle,
		})
		demoOut.UncertaintyNote = "Provider fallback (" + provider.Name() + "): " + err.Error()
		out = demoOut
	}

	if sources == nil {
		sources = []search.Source{}
	}

	return Response{
		Answer:          out.Text,
		Provider:        out.Provider,
		IsDemo:          out.IsDemo,
		UncertaintyNote: out.UncertaintyNote,
		Sources:         sources,
		GeneratedAt:     time.Now().UTC(),
	}, nil
}
