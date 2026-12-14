---
type: meta
tags: [system/config]
component: models
---

# Models — which model teaches

**What this controls:** the model a sitting runs on when nothing else is chosen, the model that
answers from the knowledge graph, and the model that embeds it. The tutor page's model menu overrides the first for one sitting, and
`sitting.py --model` for one run; `KE_EMBED_MODEL` overrides the second for one run.

The other model choices live beside the stages that make them: each stage's model menu in the
app, Control Panel's choice for the Librarian, and the defaults in each pipeline script.

---

## The contract

```yaml
version: 2

default: local

tutor:
  model: local
  rationale: >
    The local model (Qwen3.5 4B through Ollama, on this machine) is the default for every task,
    the learner's choice of 2026-11-22: no cost, nothing leaves the machine. A teaching turn follows
    its brief, the segment, the ladder of hints and the checkpoint, and the harness checks it.
    Choose a Claude model in the tutor page's menu when turns feel flat or checkpoint questions are
    poorly aimed; those are the symptoms a stronger model fixes.

graph_agent:
  model: local
  rationale: >
    The model that answers questions about what was taught from the knowledge graph (graphqa.py):
    it calls the graph's tools and answers only from what they return, its citations checked by
    code. Local by default, as every task; each question may name another (the app's menu,
    graphqa.py --model). Change it here when its answers miss what the tools returned.

embedding:
  model: qwen3-embedding:0.6b
  rationale: >
    The model that turns the knowledge graph's nodes and the questions asked of it into vectors, so
    a question finds what was taught by meaning (graph.py). Any embedding model Ollama holds can
    stand here (pull it first: ollama pull <name>). Changing it makes every node's vector again at
    the next graph.py build; nothing else changes. Qwen3-Embedding 0.6B was chosen 2026-12-03 for
    its size (0.64 GB, on this machine), its many languages and its quality for its size; the graph's
    benchmark is where another is judged against it.
```
