# Hackathon Demo Video Script: MQuen Local
**Duration**: 2 minutes 45 seconds (Hard limit: < 3 minutes)  
**Track**: Web / Chrome (#BuildHybridAI 2026)  
**Presenter**: Lead Engineer / Product Presenter  

---

### [0:00 - 0:30] Hook & Problem Statement
- **Visual**: Screen capture of typical community moderation queues overflowing with messages; transition to MQuen Local's clean, high-contrast interface.
- **Presenter**:  
  *"For volunteer moderators of small forums, open-source communities, and creator chats, moderating toxic comments is a full-time, exhausting job. But traditional cloud moderation APIs are expensive, slow, and leak private messages to remote servers.*  
  *Meet **MQuen Local**: the first in-browser hybrid comment moderation queue powered by Chrome's built-in Gemma 4 model and Firebase AI Logic. It is private, runs locally for free, and guarantees that a human moderator makes 100% of final moderation decisions."*

---

### [0:30 - 1:15] Core Architecture & On-Device Gemma 4 Demo
- **Visual**: Focus on top header showing `Online`, `Gemma: Ready`, and `Cloud Consent: Off`. Presenter clicks `+ Load 20 Synthetic Samples`.
- **Presenter**:  
  *"Let's see it in action. In the top bar, you can see our local Gemma 4 status is ready—running directly in Chrome via the Prompt API on CPU.*  
  *With one click, we load 20 synthetic sample comments. Notice how our serial queue immediately kicks in.*  
  *On this standard 8 GB RAM laptop, each comment takes about 8 seconds to process on the CPU. By running with a concurrency of 1, the browser UI remains completely responsive and smooth.*  
  *Notice the badges: our model labels this crypto scam as `spam`, this harassment as `insult`, and general feedback as `ok`—all processed 100% on-device with zero data leaving the browser."*

---

### [1:15 - 1:55] Human-In-The-Loop & On-Demand Explanations
- **Visual**: Presenter clicks `Why?` on a flagged comment; an explanation appears in under 25 words. Presenter clicks `✓ Approve` on one card, and `✕ Remove (in this app only)` on another.
- **Presenter**:  
  *"Crucially, the AI model **never deletes or approves anything autonomously**. It only provides categorized suggestions.*  
  *If a moderator needs context, clicking 'Why?' generates an on-demand, concise explanation in under 25 words.*  
  *The human moderator retains complete authority, clicking Approve, Remove, or easily relabeling any item from the dropdown."*

---

### [1:55 - 2:30] Cloud Fallback, PII Masking & In-Browser Benchmark
- **Visual**: Presenter opens the Cloud AI Consent Modal, shows the 3 explicit criteria, then switches to `/eval` benchmark page and clicks `▶ Run Benchmark`.
- **Presenter**:  
  *"When harder, non-Latin text arrives, MQuen Local falls back to Google's cloud Gemini 3.5 Flash Lite via Firebase AI Logic.*  
  *Cloud consent is strictly opt-in and revocable at any time. And before any text reaches the cloud, our central regex choke point automatically scrubs emails, phone numbers, and handles.*  
  *To prove accuracy under real browser conditions, we built an in-browser evaluation harness at `/eval`. Evaluating our 30 held-out synthetic test comments directly in desktop Chrome, MQuen Local provides full transparency with 95% Wilson confidence intervals, confusion matrix, and zero runtime errors."*

---

### [2:30 - 2:45] Conclusion & Compliance
- **Visual**: Summary card showing GitHub repository, Apache-2.0 license, and Firebase Spark plan compliance.
- **Presenter**:  
  *"MQuen Local operates 100% within the free Firebase Spark plan tier—no servers, no paid databases, and zero secrets in Git.*  
  *Fast, private, hybrid moderation for everyone. Thank you!"*
