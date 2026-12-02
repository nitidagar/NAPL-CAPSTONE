package api

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/universal-meeting-assistant/backend/database"
	"github.com/universal-meeting-assistant/backend/internal/answers"
	"github.com/universal-meeting-assistant/backend/internal/auth"
	"github.com/universal-meeting-assistant/backend/internal/meetings"
	"github.com/universal-meeting-assistant/backend/internal/questions"
	"github.com/universal-meeting-assistant/backend/internal/users"
)

type Server struct {
	auth        *auth.Service
	store       database.Store
	answers     *answers.Service
	defaultAI   string
	rateLimit   int
	rateMu      sync.Mutex
	rateBuckets map[string][]time.Time
}

type Config struct {
	DefaultAIProvider string
	RateLimitRPM      int
}

func NewServer(authSvc *auth.Service, store database.Store, ansSvc *answers.Service, cfg Config) *Server {
	rpm := cfg.RateLimitRPM
	if rpm <= 0 {
		rpm = 60
	}
	return &Server{
		auth:        authSvc,
		store:       store,
		answers:     ansSvc,
		defaultAI:   cfg.DefaultAIProvider,
		rateLimit:   rpm,
		rateBuckets: make(map[string][]time.Time),
	}
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/health", s.handleHealth)
	mux.HandleFunc("/api/v1/auth/guest", s.handleGuestAuth)
	mux.HandleFunc("/api/v1/settings", s.requireAuth(s.handleSettings))
	mux.HandleFunc("/api/v1/sessions", s.requireAuth(s.handleSessions))
	mux.HandleFunc("/api/v1/sessions/", s.requireAuth(s.handleSessionAction))
	mux.HandleFunc("/api/v1/questions/detect", s.requireAuth(s.handleQuestionDetect))
	mux.HandleFunc("/api/v1/answers/generate", s.requireAuth(s.handleAnswerGenerate))
	mux.HandleFunc("/api/v1/answers/regenerate", s.requireAuth(s.handleAnswerGenerate))
	mux.HandleFunc("/api/v1/history", s.requireAuth(s.handleHistory))
	return s.corsMiddleware(s.rateLimitMiddleware(s.loggingMiddleware(mux)))
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":     "ok",
		"aiProvider": s.defaultAI,
		"timestamp":  time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleGuestAuth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var body struct {
		Client string `json:"client"`
	}
	_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body)
	if strings.TrimSpace(body.Client) == "" {
		body.Client = "chrome-extension"
	}

	userID := auth.NewRandomID("usr")
	token, err := s.auth.IssueToken(userID, body.Client)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to issue token")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"userId": userID,
		"token":  token,
	})
}

func (s *Server) handleSettings(w http.ResponseWriter, r *http.Request, claims *auth.Claims) {
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, http.StatusOK, s.store.GetPreferences(claims.UserID))
	case http.MethodPut:
		var incoming users.Preferences
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&incoming); err != nil {
			writeError(w, http.StatusBadRequest, "invalid settings payload")
			return
		}
		incoming.UserID = claims.UserID
		saved := s.store.SavePreferences(incoming)
		writeJSON(w, http.StatusOK, saved)
	default:
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
	}
}

func (s *Server) handleSessions(w http.ResponseWriter, r *http.Request, claims *auth.Claims) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var body struct {
		Platform       string `json:"platform"`
		ConsentGranted bool   `json:"consentGranted"`
		SaveHistory    bool   `json:"saveHistory"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid session payload")
		return
	}
	if !body.ConsentGranted {
		writeError(w, http.StatusBadRequest, "explicit user consent is required")
		return
	}
	sess := s.store.CreateSession(meetings.Session{
		ID:             auth.NewRandomID("sess"),
		UserID:         claims.UserID,
		Platform:       body.Platform,
		ConsentGranted: body.ConsentGranted,
		SaveHistory:    body.SaveHistory,
		StartedAt:      time.Now().UTC(),
	})
	writeJSON(w, http.StatusCreated, sess)
}

func (s *Server) handleSessionAction(w http.ResponseWriter, r *http.Request, claims *auth.Claims) {
	if r.Method != http.MethodPost || !strings.HasSuffix(r.URL.Path, "/end") {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	trimmed := strings.TrimPrefix(r.URL.Path, "/api/v1/sessions/")
	sessionID := strings.TrimSuffix(trimmed, "/end")
	if !s.store.EndSession(sessionID, claims.UserID) {
		writeError(w, http.StatusNotFound, "session not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ended": true, "id": sessionID})
}

func (s *Server) handleQuestionDetect(w http.ResponseWriter, r *http.Request, _ *auth.Claims) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var body struct {
		Text string `json:"text"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	isQ := questions.IsQuestion(body.Text)
	writeJSON(w, http.StatusOK, map[string]any{
		"isQuestion":     isQ,
		"normalizedHash": questions.HashNormalized(body.Text),
	})
}

func (s *Server) handleAnswerGenerate(w http.ResponseWriter, r *http.Request, claims *auth.Claims) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req answers.Request
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid answer request")
		return
	}
	req.Question = strings.TrimSpace(req.Question)
	if req.Question == "" || len(req.Question) > 2000 {
		writeError(w, http.StatusBadRequest, "question must be between 1 and 2000 characters")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 22*time.Second)
	defer cancel()

	res, err := s.answers.Generate(ctx, req)
	if err != nil {
		writeError(w, http.StatusBadGateway, "answer generation failed")
		return
	}

	if req.SaveHistory {
		s.store.AppendHistory(claims.UserID, database.HistoryItem{
			ID:        auth.NewRandomID("hist"),
			SessionID: req.SessionID,
			Question:  req.Question,
			Answer:    res.Answer,
			Provider:  res.Provider,
			IsDemo:    res.IsDemo,
			CreatedAt: res.GeneratedAt,
		})
	}

	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleHistory(w http.ResponseWriter, r *http.Request, claims *auth.Claims) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items": s.store.ListHistory(claims.UserID),
	})
}

func (s *Server) requireAuth(next func(http.ResponseWriter, *http.Request, *auth.Claims)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authHeader := r.Header.Get("Authorization")
		if !strings.HasPrefix(authHeader, "Bearer ") {
			writeError(w, http.StatusUnauthorized, "missing bearer token")
			return
		}
		token := strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer "))
		claims, err := s.auth.VerifyToken(token)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "invalid or expired token")
			return
		}
		next(w, r, claims)
	}
}

func (s *Server) rateLimitMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.RemoteAddr
		now := time.Now()
		cutoff := now.Add(-1 * time.Minute)

		s.rateMu.Lock()
		recent := s.rateBuckets[key]
		filtered := recent[:0]
		for _, ts := range recent {
			if ts.After(cutoff) {
				filtered = append(filtered, ts)
			}
		}
		if len(filtered) >= s.rateLimit {
			s.rateBuckets[key] = filtered
			s.rateMu.Unlock()
			writeError(w, http.StatusTooManyRequests, "rate limit exceeded")
			return
		}
		s.rateBuckets[key] = append(filtered, now)
		s.rateMu.Unlock()

		next.ServeHTTP(w, r)
	})
}

func (s *Server) corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin == "" {
			origin = "*"
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		w.Header().Set("Access-Control-Allow-Private-Network", "true")
		w.Header().Set("Vary", "Origin")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) loggingMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		// Never log request bodies or meeting content
		log.Printf("%s %s %s", r.Method, r.URL.Path, time.Since(start).Round(time.Millisecond))
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
