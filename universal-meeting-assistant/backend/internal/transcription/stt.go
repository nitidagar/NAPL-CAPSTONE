package transcription

import (
	"context"
	"errors"
)

type Segment struct {
	Speaker string `json:"speaker"`
	Text    string `json:"text"`
}

type STTProvider interface {
	Name() string
	TranscribeChunk(ctx context.Context, audioBytes []byte, mimeType string) (Segment, error)
}

type DemoSTTProvider struct{}

func (DemoSTTProvider) Name() string { return "demo" }

func (DemoSTTProvider) TranscribeChunk(_ context.Context, audioBytes []byte, _ string) (Segment, error) {
	if len(audioBytes) == 0 {
		return Segment{}, errors.New("empty audio chunk")
	}
	return Segment{
		Speaker: "Participant",
		Text:    "[Demo STT] Configure STT_PROVIDER and STT_API_KEY in .env for server-side audio transcription.",
	}, nil
}
