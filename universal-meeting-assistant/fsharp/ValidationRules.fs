// Optional F# Business Rules & Answer Validation Reference Module
// Not required to run the core Chrome extension + Go/Node backend.

namespace Uma.Rules

type AnswerStyle =
    | Simple
    | Balanced
    | Technical

type ValidationResult =
    | Valid
    | Rejected of string

let validateQuestion (question: string) : ValidationResult =
    if System.String.IsNullOrWhiteSpace(question) then
        Rejected "Question must not be empty."
    elif question.Length > 2000 then
        Rejected "Question exceeds 2000 character limit."
    else
        Valid

let validatePrivacyDefaults (saveRawAudio: bool) (consentGranted: bool) : ValidationResult =
    if saveRawAudio then
        Rejected "Raw audio storage is disabled by privacy policy."
    elif not consentGranted then
        Rejected "Explicit user consent is required."
    else
        Valid
