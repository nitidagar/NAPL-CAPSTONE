package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

type Claims struct {
	UserID string `json:"sub"`
	Client string `json:"client"`
	Exp    int64  `json:"exp"`
}

type Service struct {
	secret []byte
	ttl    time.Duration
}

func NewService(secret string) *Service {
	if strings.TrimSpace(secret) == "" {
		secret = "dev-only-change-in-production"
	}
	return &Service{
		secret: []byte(secret),
		ttl:    24 * time.Hour,
	}
}

func (s *Service) IssueToken(userID, client string) (string, error) {
	claims := Claims{
		UserID: userID,
		Client: client,
		Exp:    time.Now().Add(s.ttl).Unix(),
	}
	headerJSON, _ := json.Marshal(map[string]string{"alg": "HS256", "typ": "JWT"})
	claimsJSON, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}

	h := base64.RawURLEncoding.EncodeToString(headerJSON)
	p := base64.RawURLEncoding.EncodeToString(claimsJSON)
	signingInput := h + "." + p
	sig := s.sign(signingInput)
	return signingInput + "." + sig, nil
}

func (s *Service) VerifyToken(token string) (*Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("invalid token format")
	}

	signingInput := parts[0] + "." + parts[1]
	expectedSig := s.sign(signingInput)
	if !hmac.Equal([]byte(parts[2]), []byte(expectedSig)) {
		return nil, errors.New("invalid token signature")
	}

	rawClaims, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, errors.New("invalid token payload")
	}

	var claims Claims
	if err := json.Unmarshal(rawClaims, &claims); err != nil {
		return nil, errors.New("malformed token claims")
	}

	if claims.Exp < time.Now().Unix() {
		return nil, errors.New("token expired")
	}
	if strings.TrimSpace(claims.UserID) == "" {
		return nil, errors.New("missing subject")
	}
	return &claims, nil
}

func (s *Service) sign(input string) string {
	mac := hmac.New(sha256.New, s.secret)
	_, _ = mac.Write([]byte(input))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func NewRandomID(prefix string) string {
	buf := make([]byte, 12)
	_, _ = rand.Read(buf)
	return prefix + "_" + hex.EncodeToString(buf)
}
