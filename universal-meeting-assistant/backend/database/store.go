package database

import (
	"sync"
	"time"

	"github.com/universal-meeting-assistant/backend/internal/meetings"
	"github.com/universal-meeting-assistant/backend/internal/users"
)

type HistoryItem struct {
	ID          string    `json:"id"`
	SessionID   string    `json:"sessionId"`
	Question    string    `json:"question"`
	Answer      string    `json:"answer"`
	Provider    string    `json:"provider"`
	IsDemo      bool      `json:"isDemo"`
	CreatedAt   time.Time `json:"createdAt"`
}

type Store interface {
	GetPreferences(userID string) users.Preferences
	SavePreferences(prefs users.Preferences) users.Preferences
	CreateSession(sess meetings.Session) meetings.Session
	EndSession(sessionID, userID string) bool
	AppendHistory(userID string, item HistoryItem)
	ListHistory(userID string) []HistoryItem
}

type MemoryStore struct {
	mu       sync.RWMutex
	prefs    map[string]users.Preferences
	sessions map[string]meetings.Session
	history  map[string][]HistoryItem
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		prefs:    make(map[string]users.Preferences),
		sessions: make(map[string]meetings.Session),
		history:  make(map[string][]HistoryItem),
	}
}

func (m *MemoryStore) GetPreferences(userID string) users.Preferences {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if p, ok := m.prefs[userID]; ok {
		return p
	}
	return users.DefaultPreferences(userID)
}

func (m *MemoryStore) SavePreferences(prefs users.Preferences) users.Preferences {
	m.mu.Lock()
	defer m.mu.Unlock()
	prefs.UpdatedAt = time.Now().UTC()
	m.prefs[prefs.UserID] = prefs
	return prefs
}

func (m *MemoryStore) CreateSession(sess meetings.Session) meetings.Session {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sessions[sess.ID] = sess
	return sess
}

func (m *MemoryStore) EndSession(sessionID, userID string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.sessions[sessionID]
	if !ok || s.UserID != userID {
		return false
	}
	now := time.Now().UTC()
	s.EndedAt = &now
	m.sessions[sessionID] = s
	return true
}

func (m *MemoryStore) AppendHistory(userID string, item HistoryItem) {
	m.mu.Lock()
	defer m.mu.Unlock()
	items := append([]HistoryItem{item}, m.history[userID]...)
	if len(items) > 100 {
		items = items[:100]
	}
	m.history[userID] = items
}

func (m *MemoryStore) ListHistory(userID string) []HistoryItem {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]HistoryItem, len(m.history[userID]))
	copy(out, m.history[userID])
	return out
}
