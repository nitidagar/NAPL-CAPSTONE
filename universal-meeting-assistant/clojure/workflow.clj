;; Optional Clojure AI Workflow Rules Reference Module
;; Not required to run the core Chrome extension + Go/Node backend.

(ns uma.workflow
  (:require [clojure.string :as str]))

(def default-policy
  {:max-answer-sentences 3
   :require-consent true
   :store-raw-audio false
   :allow-unverified-citations false})

(defn classify-question
  "Classifies a meeting question into :technical, :factual, or :general."
  [question]
  (let [q (str/lower-case (or question ""))]
    (cond
      (re-find #"(postgres|sql|latency|api|docker|kubernetes|architecture)" q) :technical
      (re-find #"(who|when|where|release date|version|standard)" q) :factual
      :else :general)))
