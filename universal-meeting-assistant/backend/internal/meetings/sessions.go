package meetings

import "time"

type Session struct {
	ID             string     `json:"id"`
	UserID         string     `json:"userId"`
	Platform       string     `json:"platform"`
	ConsentGranted bool       `json:"consentGranted"`
	SaveHistory    bool       `json:"saveHistory"`
	StartedAt      time.Time  `json:"startedAt"`
	EndedAt        *time.Time `json:"endedAt,omitempty"`
}
