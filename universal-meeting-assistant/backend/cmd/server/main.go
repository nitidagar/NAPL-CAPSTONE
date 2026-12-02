package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/universal-meeting-assistant/backend/database"
	"github.com/universal-meeting-assistant/backend/internal/answers"
	"github.com/universal-meeting-assistant/backend/internal/api"
	"github.com/universal-meeting-assistant/backend/internal/auth"
	"github.com/universal-meeting-assistant/backend/internal/providers"
	"github.com/universal-meeting-assistant/backend/internal/search"
)

func envOrDefault(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	port := envOrDefault("PORT", "8080")
	jwtSecret := envOrDefault("JWT_SECRET", "dev-only-change-in-production")
	aiProvider := envOrDefault("AI_PROVIDER", "demo")
	aiKey := os.Getenv("AI_API_KEY")
	aiModel := os.Getenv("AI_MODEL")
	aiBaseURL := os.Getenv("AI_BASE_URL")
	searchMode := envOrDefault("SEARCH_PROVIDER", "wikipedia")

	rpm, err := strconv.Atoi(envOrDefault("RATE_LIMIT_RPM", "60"))
	if err != nil {
		rpm = 60
	}

	timeoutSec, err := strconv.Atoi(envOrDefault("AI_TIMEOUT_SECONDS", "20"))
	if err != nil {
		timeoutSec = 20
	}
	timeout := time.Duration(timeoutSec) * time.Second

	providerRegistry := map[string]providers.AIProvider{
		"demo":   providers.DemoProvider{},
		"openai": providers.NewOpenAIProvider(aiKey, aiBaseURL, aiModel, timeout),
		"gemini": providers.NewGeminiProvider(aiKey, aiModel, timeout),
	}

	var searchProvider search.Provider = search.DisabledProvider{}
	if searchMode == "wikipedia" {
		searchProvider = search.NewWikipediaProvider(4 * time.Second)
	}

	authSvc := auth.NewService(jwtSecret)
	store := database.NewMemoryStore()
	answerSvc := answers.NewService(providerRegistry, searchProvider)

	srv := api.NewServer(authSvc, store, answerSvc, api.Config{
		DefaultAIProvider: aiProvider,
		RateLimitRPM:      rpm,
	})

	httpSrv := &http.Server{
		Addr:              ":" + port,
		Handler:           srv.Routes(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("Universal AI Meeting Assistant Go backend listening on http://localhost:%s (AI_PROVIDER=%s)", port, aiProvider)
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(ctx)
}
