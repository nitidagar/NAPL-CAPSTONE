package questions

import (
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"strings"
)

var (
	nonWordRe      = regexp.MustCompile(`[^\w\s]`)
	multiSpaceRe   = regexp.MustCompile(`\s+`)
	interrogative  = regexp.MustCompile(`(?i)^(what|why|how|when|where|who|whom|whose|which|can|could|would|should|will|do|does|did|is|are|was|were|have|has|had|explain|describe|clarify|tell me|tell us)\b`)
	fillerPatterns = []*regexp.Regexp{
		regexp.MustCompile(`(?i)^(hi|hey|hello)\b`),
		regexp.MustCompile(`(?i)^how are you( doing)?\??$`),
		regexp.MustCompile(`(?i)^(can|could) you hear me\??$`),
		regexp.MustCompile(`(?i)^(can|could) you see (my |the )?screen\??$`),
	}
)

func Normalize(text string) string {
	clean := strings.ToLower(strings.TrimSpace(text))
	clean = nonWordRe.ReplaceAllString(clean, " ")
	clean = multiSpaceRe.ReplaceAllString(clean, " ")
	return strings.TrimSpace(clean)
}

func HashNormalized(text string) string {
	sum := sha256.Sum256([]byte(Normalize(text)))
	return hex.EncodeToString(sum[:])
}

func IsQuestion(text string) bool {
	trimmed := strings.TrimSpace(text)
	if len(trimmed) < 6 {
		return false
	}
	for _, re := range fillerPatterns {
		if re.MatchString(trimmed) {
			return false
		}
	}
	if strings.HasSuffix(trimmed, "?") {
		return len(strings.Fields(trimmed)) >= 3
	}
	if interrogative.MatchString(trimmed) {
		return len(strings.Fields(trimmed)) >= 4
	}
	return false
}
