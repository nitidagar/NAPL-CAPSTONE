package users

import "time"

type Preferences struct {
	UserID        string    `json:"userId"`
	AIProvider    string    `json:"aiProvider"`
	AIModel       string    `json:"aiModel"`
	Language      string    `json:"language"`
	AnswerLength  string    `json:"answerLength"`
	AnswerStyle   string    `json:"answerStyle"`
	DetectionMode string    `json:"detectionMode"`
	EnableSearch  bool      `json:"enableSearch"`
	SaveHistory   bool      `json:"saveHistory"`
	Theme         string    `json:"theme"`
	UpdatedAt     time.Time `json:"updatedAt"`
}

func DefaultPreferences(userID string) Preferences {
	return Preferences{
		UserID:        userID,
		AIProvider:    "demo",
		Language:      "en",
		AnswerLength:  "concise",
		AnswerStyle:   "balanced",
		DetectionMode: "auto",
		EnableSearch:  true,
		SaveHistory:   false,
		Theme:         "light",
		UpdatedAt:     time.Now().UTC(),
	}
}
