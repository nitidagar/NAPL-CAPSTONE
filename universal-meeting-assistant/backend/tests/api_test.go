package tests

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/universal-meeting-assistant/backend/database"
	"github.com/universal-meeting-assistant/backend/internal/answers"
	"github.com/universal-meeting-assistant/backend/internal/api"
	"github.com/universal-meeting-assistant/backend/internal/auth"
	"github.com/universal-meeting-assistant/backend/internal/providers"
	"github.com/universal-meeting-assistant/backend/internal/questions"
	"github.com/universal-meeting-assistant/backend/internal/search"
)

func newTestRouter() http.Handler {
	authSvc := auth.NewService("test-secret-123")
	store := database.NewMemoryStore()
	registry := map[string]providers.AIProvider{
		"demo":   providers.DemoProvider{},
		"openai": providers.NewOpenAIProvider("", "", "", 0),
	}
	ansSvc := answers.NewService(registry, search.DisabledProvider{})
	srv := api.NewServer(authSvc, store, ansSvc, api.Config{
		DefaultAIProvider: "demo",
		RateLimitRPM:      100,
	})
	return srv.Routes()
}

func TestQuestionDetection(t *testing.T) {
	if !questions.IsQuestion("How does PostgreSQL indexing work?") {
		t.Fatal("expected explicit question to be detected")
	}
	if !questions.IsQuestion("Can you explain our deployment pipeline") {
		t.Fatal("expected interrogative without question mark to be detected")
	}
	if questions.IsQuestion("Can you hear me?") {
		t.Fatal("expected filler check to be ignored")
	}
}

func TestHealthAndAuthFlow(t *testing.T) {
	handler := newTestRouter()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on health, got %d", rec.Code)
	}

	// Protected endpoint without token must fail
	unauthReq := httptest.NewRequest(http.MethodGet, "/api/v1/settings", nil)
	unauthRec := httptest.NewRecorder()
	handler.ServeHTTP(unauthRec, unauthReq)
	if unauthRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", unauthRec.Code)
	}

	// Issue guest token
	authBody := bytes.NewBufferString(`{"client":"test"}`)
	authReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/guest", authBody)
	authRec := httptest.NewRecorder()
	handler.ServeHTTP(authRec, authReq)
	if authRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on guest auth, got %d", authRec.Code)
	}

	var authResp struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(authRec.Body.Bytes(), &authResp); err != nil || authResp.Token == "" {
		t.Fatal("expected non-empty token")
	}

	// Generate answer in Demo Mode + fallback when key missing
	genBody := bytes.NewBufferString(`{"question":"How does PostgreSQL indexing work?","aiProvider":"openai","saveHistory":false}`)
	genReq := httptest.NewRequest(http.MethodPost, "/api/v1/answers/generate", genBody)
	genReq.Header.Set("Authorization", "Bearer "+authResp.Token)
	genRec := httptest.NewRecorder()
	handler.ServeHTTP(genRec, genReq)
	if genRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on answer generate, got %d", genRec.Code)
	}

	var genResp answers.Response
	if err := json.Unmarshal(genRec.Body.Bytes(), &genResp); err != nil {
		t.Fatalf("failed to decode answer response: %v", err)
	}
	if !genResp.IsDemo || genResp.Answer == "" {
		t.Fatalf("expected demo fallback answer when API key is missing, got %+v", genResp)
	}
}
