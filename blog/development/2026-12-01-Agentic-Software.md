<!-- tags: agents, llm, rag, architecture -->
# Elements of Agentic Software Design

This article covers the main design elements of LLM-based agentic software. It treats agents as software components inside larger systems and focuses on decomposition, data access, control of side effects, security, observability, and validation.

## Hierarchical Software Decomposition

Software systems manage complexity through hierarchical decomposition. A system is split into vertical layers, and each layer is split into horizontal components that cover different concerns within that layer.

Two structural rules remain stable across implementations:

* A component should directly depend only on the next layer below it.
* Components in the same layer interact through explicit interfaces and documented contracts.

Every component can be decomposed again into subcomponents that follow the same pattern. This applies equally to user-facing applications, services, data pipelines, and agent runtimes.

Components can live:

* in the same process, communicating through language and runtime calling conventions
* in different processes on one machine
* on different machines, communicating through network protocols such as TCP or HTTP

The exact decomposition depends on functional requirements and engineering constraints such as latency, throughput, operational cost, failure isolation, and deployment boundaries.

Component communication must be explicit and documented:

* In synchronous communication, the caller blocks until the callee returns a result or fails.
* In asynchronous communication, the caller only waits for request submission or acknowledgment, and completion arrives through polling, messaging, callbacks, or workflow state changes.

This model matters for agentic systems because LLM calls, tool calls, vector stores, and external APIs are all component boundaries with latency, failure modes, and interface contracts.

The same layered decomposition can be shown as a stack of layers, with each layer split into separate horizontal components:

```mermaid
flowchart LR
    subgraph L1[Layer 1: User-facing]
        direction TB
        UI[UI]
        API[API]
    end

    subgraph L2[Layer 2: Orchestration]
        direction TB
        ROUTER[Router]
        WORKFLOW[Workflow]
        AGENTRT[Agent runtime]
    end

    subgraph L3[Layer 3: Domain services]
        direction TB
        SERVICEA[Service A]
        SERVICEB[Service B]
        POLICY[Policy / validation]
    end

    subgraph L4[Layer 4: Data and external systems]
        direction TB
        DB[(DB)]
        SEARCH[(Search index)]
        EXT[External APIs]
    end

    UI --> ROUTER
    API --> WORKFLOW
    ROUTER --> SERVICEA
    WORKFLOW --> AGENTRT
    AGENTRT --> SERVICEB
    SERVICEA --> DB
    SERVICEB --> SEARCH
    POLICY --> EXT

    UI --- API
    ROUTER --- WORKFLOW
    WORKFLOW --- AGENTRT
    SERVICEA --- SERVICEB
    SERVICEB --- POLICY
    DB --- SEARCH
```

## System Coding

System code can be written manually, generated with coding agents, or built through a mixture of both. Maintainability depends less on who wrote the code and more on whether the design, interfaces, invariants, and validation logic are explicit.

For LLM-assisted implementation, the work still follows the same logical steps:

1. Solution architecture: decompose the system into layers and components, recursively where needed.
2. Functional specification: define interfaces, data contracts, invariants, and non-functional constraints for each component.
3. Development: implement the components and keep related design notes and operational documentation aligned with the code.
4. Testing: validate components in isolation and validate the integrated system under realistic workflows and failure conditions.

Generated code still needs the same controls as hand-written code: type safety, deterministic validation, documentation of interfaces, regression tests, and review of security-sensitive paths. LLM-generated code is not self-validating.

## Agentic Components

An agent is an autonomous software component that receives input, evaluates the current state, decides on one or more actions, and iterates toward a goal. An agent may rely on an LLM for part of that decision loop, but the surrounding runtime remains ordinary software.

A typical agent contains the following parts:

* goal and termination conditions
* input context assembly
* tool surface
* decision loop
* state handling
* output validation
* side-effect execution

Non-agentic and agentic components can coexist in the same system. An agent often sits at a decision boundary while deterministic components handle storage, validation, transactionality, scheduling, and access control.

The input to an agent can come from:

* a human user
* another agent
* a non-agentic software component
* scheduled or event-driven system input

Systems can use LLMs in two broad ways:

* as the main interface for interpreting human intent
* inside internal components that plan, retrieve data, classify, transform, or decide what action to take next

An agent does not need an LLM by definition, but most current agentic systems use one for non-deterministic decision steps.

### Agent Runtime Control

An agent runtime needs explicit control boundaries. Without them, the agent loop becomes expensive, slow, and difficult to validate.

Typical runtime controls include:

* maximum number of loop iterations
* wall-clock deadlines
* token and cost budgets
* restricted tool visibility per step
* structured output requirements
* approval gates before side effects

These controls belong in deterministic runtime code, not only in prompts. Prompts describe behavior. The runtime enforces limits.

An agent loop is only one part of the runtime. The runtime assembles context, exposes tools, enforces budgets, validates output, and decides whether an action is allowed to execute:

```mermaid
flowchart LR
    INPUT[Input or event] --> CTX[Context assembly]
    CTX --> LOOP[LLM decision loop]
    LOOP -->|tool call| TOOLS[Tool surface]
    TOOLS --> LOOP
    LOOP --> OUT[Proposed output or action]
    OUT --> VALIDATE[Deterministic validation]
    VALIDATE -->|approved| EXEC[Execute side effect]
    EXEC --> STATE[Update state]
    VALIDATE -->|rejected| REPAIR[Return error or retry]
    STATE --> DONE{Goal met or budget exhausted?}
    REPAIR --> DONE
    DONE -->|no| CTX
    DONE -->|yes| FINAL[Final response or stop]
```

### Sub-Agents

The same hierarchical decomposition used for software components also applies to agentic components. An agent can depend on subcomponents that are either deterministic components or other agents, often called sub-agents.

Sub-agents are exposed either as directly callable components or as tools that the parent agent may invoke. Each sub-agent can have its own prompt, model, state policy, budget, and validation rules.

Sub-agents are introduced to separate concerns such as:

* planning versus execution
* retrieval versus synthesis
* security review versus code generation
* classification versus long-form response generation

This decomposition changes the control and reasoning surface, but it also increases:

* latency
* orchestration complexity
* failure modes
* observability requirements
* regression-testing cost

Model selection is therefore a system-level design problem. Smaller models can handle narrow tasks with lower cost and latency, while broader tasks may need stronger models. A mixed-model design reduces some costs and increases validation complexity because behavior now depends on multiple model/tool combinations.

## Feeding LLMs with Data

At runtime, current LLM systems expose two main channels for data:

* prompt and chat history
* tools and function calls

Both channels are bounded by context limits, tool limits, latency, and cost. Agentic system design is largely the discipline of deciding what information is assembled directly into context, what is retrieved on demand, and what is kept outside the model until needed.

The critical property is not that one model invocation can hold the whole search space. The critical property is that an agent can traverse a larger search space through repeated retrieval and tool use, while deterministic runtime code decides what data sources and actions are available.

Feeding an agent with data is different from pretraining or fine-tuning:

1. Pretraining and fine-tuning shape model behavior from datasets. Runtime retrieval provides the task-specific data needed for the current problem.
2. Fine-tuning may need anything from small to large datasets, depending on the task and method. It is not defined by one dataset size threshold.
3. Even a fine-tuned model still needs access to current task data when the problem depends on up-to-date or user-specific information.

### Exposing Structured Data to Agents

Tools are the main mechanism for exposing structured data to agents. When the data has a schema, the agent can often access it through SQL, APIs, or query-oriented service interfaces.

SQL is compatible with LLM-driven retrieval when the exposure is constrained:

* the connection is read-only unless mutation is explicitly required
* only approved tables or views are visible
* tenant filtering and access-control filtering are applied before the model sees the data
* schemas and column meanings are documented in tool descriptions

API-based access works in the same way, but tool design needs attention because the number of tools per model call is limited. Large API surfaces therefore need grouping, routing, or a smaller set of search-oriented tools instead of exposing every endpoint directly.

The tool surface itself can be exposed in two different ways. One design gives the agent a deterministic tool set up front for the current workflow, step, or policy context. Another design gives the agent an indirection tool that is always present and is used to query, select, or activate a narrower set of tools for the next step.

The indirection pattern keeps the full operational surface out of the model context. The model first interacts with a deterministic routing layer that maps the current task, namespace, permission scope, or tenant context to an approved subset of capabilities. This is relevant when the underlying API surface is too large to expose in one call or when tool visibility depends on policy evaluated outside the model.

The difference between the two patterns is easier to see when the workflow is drawn directly:

```mermaid
flowchart LR
    TASK[Task or workflow step]

    subgraph FIXED[Fixed tool surface]
        direction TB
        FA[Agent]
        FT[Approved tools for this step]
        FR[Structured result]
        FA -->|direct tool call| FT
        FT --> FR
        FR --> FA
    end

    subgraph DYNAMIC[Dynamic tool surface through query tool]
        direction TB
        DA[Agent]
        DQ[Query or capability-discovery tool]
        DR[Deterministic routing or policy layer]
        DS[Approved scoped tool set]
        DT[Selected tool call]
        DX[Structured result]
        DA -->|query current task, scope, or namespace| DQ
        DQ --> DR
        DR --> DS
        DS -->|expose handles for next step| DA
        DA -->|call selected scoped tool| DT
        DT --> DX
        DX --> DA
    end

    TASK --> FA
    TASK --> DA
```

In the fixed pattern, the workflow decides the tool set before the model call. In the dynamic pattern, the workflow first exposes a query path into a deterministic routing layer, and that layer decides which narrower capability set becomes visible for the following tool call.

Large binary payloads such as images, archives, or generated reports should remain outside normal chat history. The agent can first retrieve references or metadata, then request the large object through a separate tool when needed.

Structured tool interfaces usually exchange JSON. That makes validation, schema checking, and post-processing deterministic. Tool calls and tool arguments can be validated before execution, and tool results can be normalized before the agent sees them.

### Exposing Textual Data to Agents

Text is the natural medium of LLMs, but large text corpora still need preprocessing and retrieval design. Raw document dumps do not scale.

A text pipeline normally performs ingestion, normalization, chunking, metadata extraction, indexing, and freshness tracking. Query access is then exposed through tools that return narrow, attributable slices of the corpus.

[Retrieval-Augmented Generation (RAG)](https://arxiv.org/abs/2005.11401) commonly uses vector embeddings and a database or index that stores:

* chunk embeddings
* chunk metadata
* references back to the original documents
* sometimes previous and next chunk references for local context reconstruction

Embedding-based retrieval is one option, not the whole design. It can be combined with:

* classical lexical search
* metadata filtering
* document graph traversal
* deterministic ranking rules

This hybrid approach matters because lexical search, embeddings, and metadata filters fail in different ways. Combining them changes recall and attribution characteristics while keeping the retrieval surface controllable.

Embeddings are model-dependent artifacts. Changing the embedding model usually requires re-indexing because vector spaces are not interchangeable.

Text-like representations can be built for non-text media. Images, audio, and diagrams can be processed into captions, transcripts, tags, or extracted structure and then indexed as documents that still retain links back to the original media.

The retrieval path and the ingestion path are separate flows that meet at the retrieval index:

```mermaid
flowchart LR
    subgraph INGEST[Ingestion path]
        DOCS[Documents or media]
        PREP[Normalize / chunk / extract metadata]
        INDEX[(Text / vector index)]
        DOCS --> PREP --> INDEX
    end

    subgraph QUERY[Query path]
        USER[User or upstream agent]
        AGENT[Agent]
        RETRIEVE[Retrieval tool]
        CONTEXT[Selected context]
        MODEL[LLM]
        USER --> AGENT --> RETRIEVE --> INDEX
        INDEX --> CONTEXT --> MODEL --> AGENT
    end
```

### Caching Data

Context windows are scarce, so tool outputs should not automatically remain in long chat history. Agents can reissue retrieval steps when needed, and deterministic code can cache results below the model layer.

Caching can exist at several levels:

* tool implementation caches
* retrieval-result caches
* document-chunk caches
* model provider prefix caches

Cache design needs explicit invalidation rules. Cached data depends on source freshness, tenant scope, access rights, prompt shape, model version, and tool version. A cache that ignores these dimensions produces stale or cross-scope results.

### Managing LLM Session History

Most frameworks provide helpers for maintaining chat history. In production systems, history handling usually needs explicit control instead of blind accumulation.

Session history design aims to keep the active context window small while preserving the information that affects current behavior. That usually means splitting information into categories such as:

* current task state
* durable user memory
* retrieval results
* audit records
* working summaries and checkpoints

A common pattern is to keep a compact session summary for the agent, move large retrieval results outside chat history, and rebuild context on demand through tools. Summary generation can itself be delegated to helper components, but the runtime must still control when summaries replace raw history and what data remains attributable.

The two common history-management patterns are easier to compare when the workflow is shown directly:

```mermaid
flowchart LR
    TURN[New user turn or workflow event]

    subgraph INLINE[Inline managed history]
        direction TB
        IA[Agent]
        IS[Session summary and current task state]
        IR[Retrieval and memory tools]
        IP[Prompt assembly]
        TURN --> IP
        IS --> IP
        IP --> IA
        IA -->|retrieve more context if needed| IR
        IR --> IA
    end

    subgraph TOOL[History exposed through tools]
        direction TB
        TA[Agent]
        TQ[History query tool]
        TH[History store]
        TP[Minimal prompt assembly]
        TURN --> TP --> TA
        TA -->|query needed history slice| TQ
        TQ --> TH
        TH -->|selected records| TA
    end
```

In the inline pattern, the runtime decides before the model call which summary and current state enter the prompt. In the tool-based pattern, the prompt stays smaller and the model retrieves history slices on demand through a constrained interface.

Hidden model reasoning should not be treated as a durable session artifact. Systems can store structured rationales, plan summaries, and decision traces that the runtime explicitly asks for, but those artifacts are not equivalent to the model's internal reasoning process.

Another pattern is to expose session history through tools instead of injecting it directly into every prompt. In that design, the model can query selected history slices on demand, while deterministic runtime code controls read scope, write rules, retention policy, and which records may be updated. History writes should stay constrained to structured artifacts such as summaries, checkpoints, or explicitly approved memory records, not arbitrary model-authored rewrites of prior conversation.

## Dealing with Agentic Output

Agent output can appear as:

* free-form text
* structured data such as JSON
* tool calls
* environment-changing actions executed through tools

All agent output is untrusted until validated. That includes natural-language answers, tool arguments, generated code, query text, and file or network operations requested through tools.

The surrounding system therefore needs:

* schema validation
* bounds checking
* policy checks
* approval gates where required
* deterministic execution wrappers
* clear error handling and retry rules

Separating decision from execution is a stable pattern. The model proposes an action. Deterministic code validates and executes it.

## Security Considerations

Agentic output should be treated with the same distrust applied to external user input. The agent is a powerful planner, not a trusted policy boundary.

Security work in agentic systems includes:

* validation of structured input and output
* least-privilege tool design
* isolation of secrets from the model context
* prompt-injection resistance in retrieved content
* tenant and scope filtering before retrieval
* approval boundaries for sensitive actions
* auditing of side effects

Tools should expose only the rights needed for the task. When an agent acts on behalf of a user, the model should not see raw user secrets. One pattern is to pass a non-guessable user or session identifier into tool calls and let deterministic backend code resolve that identifier to credentials or policy-scoped access.

Prompt injection is a first-class concern. Retrieved documents, web pages, issue descriptions, emails, and code comments can contain instructions aimed at the model. Those instructions are data, not trusted policy. The runtime, tool design, and prompt structure must enforce that distinction.

Cross-tenant data exposure is another core risk. Access control must be enforced in the underlying data sources, retrieval views, and tool implementations before any result is sent to the model.

The distinction between short-lived session state and longer-lived memory leads directly to the next section.

## Agentic Memory

"Memory" is the data preserved from previous interactions that may affect later behavior. In many systems this means preserved user-specific facts, long-lived preferences, stable operating context, or previously clarified constraints.

Not all agents need memory. Memory matters most when input is incomplete, ambiguous, or distributed across time, which is common in human interaction and multi-agent workflows.

Memory is distinct from several other concepts:

* session history: the short-lived active conversation state
* audit log: the record of what happened
* retrieval corpus: the external knowledge source
* workflow state: the current execution status of a task

One of the core tools for agents handling ambiguous input is the ability to ask clarifying questions. Memory reduces repeated clarification, but it does not remove the need for clarification when key facts remain missing.

Memory can be exposed to the model through prompts or tools in the same way as other data sources, subject to the same context, retrieval, and security constraints.

### Memory Storage Design

Memory originates from input and validated interaction facts, not from treating every model response as truth. A memory system therefore needs rules for what can be written, when it can be updated, and how conflicting memories are handled.

Memory storage is separate from auditing. The audit log records events. Memory stores selected facts that may matter later.

A memory system usually needs:

* provenance for each memory item
* timestamps and recency signals
* overwrite and conflict rules
* explicit deletion paths
* tenant and subject scoping
* retrieval methods for short-term and long-term memory

The term "memory" is helpful because it mirrors several properties of human memory that also matter in system design:

* memory is finite
* memory decays or becomes less relevant over time
* repeated facts strengthen confidence
* selection matters more than total retention
* retrieval speed matters

Memory can be saved explicitly when the input actor asks for persistence, or implicitly when deterministic policies decide that a validated fact should be stored.

The distinction between active session state, durable memory, and audit history is easier to see when the three stores are separated:

```mermaid
flowchart TD
    USER[User or upstream input] --> SESSION[Active session state]
    USER --> MEMORYWRITE[Memory write policy]
    USER --> AUDIT[Audit log]

    SESSION --> AGENT[Agent runtime]
    MEMORY[(Memory store)] --> AGENT
    AUDITLOG[(Audit store)]

    MEMORYWRITE -->|validated facts only| MEMORY
    AGENT --> AUDIT
    AUDIT --> AUDITLOG
```

The audit log remains a separate record of events and side effects. The next section focuses on that audit boundary directly.

## Auditing Agentic Systems

An agentic system is a decision-making system. Trust therefore depends on traceability, attribution, and reconstructable execution history.

Audit data usually includes:

* agent inputs
* system prompts and configuration versions
* tool calls and tool arguments
* selected tool results or references to stored results
* validation outcomes
* final outputs
* side effects performed in the environment
* model, prompt, and workflow version identifiers

Large retrieval results do not always need to be stored inline in the audit trail. It is often enough to keep references, hashes, identifiers, or summarized provenance, while the data source itself remains separately queryable.

Auditing hidden model reasoning is neither complete nor reliable as a control mechanism. The durable artifacts should instead be explicit rationale summaries, decision traces, validation results, and recorded state transitions that the system can inspect later.

The audit trail captures what happened. The surrounding execution model still needs to account for the fact that most agentic systems operate across remote service boundaries.

## Agents as Distributed Systems

Agentic systems are distributed systems. LLM endpoints are usually remote network services. Databases, search indexes, APIs, queues, object stores, and workflow engines are also remote boundaries in most deployments.

The same distributed-system concerns therefore apply:

* retries
* timeouts
* backoff
* idempotence
* ordering
* compensating actions
* partial failure handling
* consistency boundaries

Agents need to operate inside these constraints, not outside them. If an agent can trigger external actions, the surrounding runtime must make repeated execution safe or explicitly block unsafe retries.

## Protocols and Interoperability

As agentic systems move across process, product, and organization boundaries, protocol design becomes part of the system architecture. The protocol defines message structure, capability discovery, state transfer, tool invocation shape, and the trust boundary between participants.

Several protocol families now cover different integration edges:

| Protocol | Primary boundary | Main focus |
| --- | --- | --- |
| [Agent Client Protocol (ACP)](https://agentclientprotocol.com/get-started/introduction) | agent client to agent service | standard request and response flow for invoking agents from clients and developer tools |
| [Agent2Agent (A2A)](https://a2a-protocol.org/latest/) | agent to agent | inter-agent communication, capability exchange, and task handoff |
| [Model Context Protocol (MCP)](https://modelcontextprotocol.io/docs/2026-07-28/getting-started/intro) | model runtime to tools and data sources | uniform access to external tools, resources, and prompts |
| [OpenAPI](https://www.openapis.org/) / [JSON-RPC](https://www.jsonrpc.org/specification) / [gRPC](https://grpc.io/docs/what-is-grpc/introduction/) | general service boundaries | ordinary service contracts often used under or beside agent-specific protocols |

These protocols solve different problems and can appear together in one system. A user-facing tool can call an agent through [ACP](https://agentclientprotocol.com/get-started/introduction), that agent can access tools through [MCP](https://modelcontextprotocol.io/docs/2026-07-28/getting-started/intro), and a specialist agent can delegate part of the work to another agent through [A2A](https://a2a-protocol.org/latest/).

### Agent Client Protocol (ACP)

[ACP](https://agentclientprotocol.com/get-started/introduction) standardizes the boundary between an agent client and an agent service. It focuses on how a client submits work to an agent, how the agent reports status and results, how observability can be attached to those interactions, and how an implementation exposes capabilities in a form that clients can integrate consistently.

This boundary matters when the same agent service needs to be consumed by different developer tools, UIs, or automation layers without a separate custom integration for each client.

```mermaid
flowchart LR
    CLIENT[Client or developer tool] --> REQ[ACP request]
    REQ --> AGENT[Agent service]
    AGENT --> STATUS[Status or progress]
    AGENT --> RESULT[Final result]
    STATUS --> CLIENT
    RESULT --> CLIENT
```

### Agent2Agent (A2A)

[A2A](https://a2a-protocol.org/latest/) standardizes communication between agents rather than between a human-facing client and a single agent endpoint. It covers how one agent describes its capabilities, receives delegated work, returns intermediate or final results, and participates in multi-agent task execution.

This boundary matters when systems decompose work into cooperating agents that may run in different runtimes, products, or trust domains.

```mermaid
flowchart LR
    AGENTA[Agent A] --> DISCOVER[Capability discovery]
    DISCOVER --> AGENTB[Agent B]
    AGENTA --> DELEGATE[Task delegation]
    DELEGATE --> AGENTB
    AGENTB --> UPDATE[Intermediate or final result]
    UPDATE --> AGENTA
```

### Model Context Protocol (MCP)

[MCP](https://modelcontextprotocol.io/docs/2026-07-28/getting-started/intro) standardizes how a model runtime connects to external tools, resources, and prompt-like reusable context. It separates the model host from the implementation details of file access, database access, web retrieval, or other tool surfaces.

This boundary matters because tool access is one of the main control points in agentic software. MCP provides a common protocol for exposing that access, while deterministic policy code still decides what a given user, session, or agent is allowed to call.

Implementations around MCP often introduce additional host-side concepts for routing or separating interaction flows. One example is Claude Code's documented channel model at [channels reference](https://code.claude.com/docs/en/channels-reference), which shows how a host can partition communication paths around tools and agent workflows without changing the underlying need for explicit protocol and policy boundaries.

```mermaid
flowchart LR
    HOST[Model host or agent runtime] --> MCP[MCP boundary]
    MCP --> TOOLS[Tools]
    MCP --> RESOURCES[Resources]
    MCP --> PROMPTS[Prompt or context sources]
    TOOLS --> EXT1[External systems]
    RESOURCES --> EXT2[Data sources]
    PROMPTS --> HOST
```

#### Exposing MCP tools to agents

When a system has many MCP-exposed tools, the main design question is not only how to expose them, but also how much of that tool surface should be visible to a given agent at one time.

Several design rules keep this boundary manageable:

* expose only the tools that match the agent's role, tenant scope, and execution context
* keep tool descriptions short, explicit, and operational rather than broad or ambiguous
* separate capability discovery from side-effect execution when the tool catalog is large
* validate every selected tool call against deterministic policy before execution

One common pattern is to place a deterministic capability-selection layer in front of the full MCP tool set. Instead of exposing hundreds of concrete functions directly, the runtime exposes a smaller discovery or routing tool that returns the subset of tools relevant to the current task, resource type, or user scope.

In that model, the agent first asks the discovery tool what capabilities exist for the current situation. The runtime then exposes or authorizes only that narrower set of tools for the next step. This keeps the active tool surface smaller, reduces accidental misuse, and makes auditing easier because capability selection becomes an explicit event in the execution trace.

```mermaid
flowchart LR
    AGENT[Agent] --> DISCOVERY[Discovery or routing tool]
    DISCOVERY --> POLICY[Deterministic policy and scope filter]
    POLICY --> TOOLSET[Relevant MCP tool subset]
    TOOLSET --> CALL[Selected tool call]
    CALL --> EXEC[Deterministic execution wrapper]
    EXEC --> RESULT[Tool result]
    RESULT --> AGENT
```

### General Service Protocols

Not every boundary in an agentic system needs an agent-specific protocol. Conventional protocols such as HTTP with [OpenAPI](https://www.openapis.org/), [JSON-RPC](https://www.jsonrpc.org/specification), [gRPC](https://grpc.io/docs/what-is-grpc/introduction/), queues, and event streams still carry much of the deterministic service-to-service communication in production systems.

These conventional protocols are often the stable substrate below the agent layer. An MCP server can wrap an existing HTTP or gRPC service, and an A2A participant can internally rely on ordinary APIs, message buses, and workflow engines.

## Testing and Software Validation

Agentic systems need the same component testing as other software and additional evaluation for model-dependent behavior.

Validation usually spans several layers:

* unit tests for deterministic components
* integration tests for tools, storage, and workflow boundaries
* end-to-end tests for agent workflows
* replay tests against captured scenarios
* task-level evaluations for response quality, retrieval quality, and action correctness
* adversarial tests for prompt injection, malformed tool arguments, and policy bypass attempts

LLM interaction testing is largely system-integration testing because model behavior depends on prompt wording, tool descriptions, retrieval quality, model version, and surrounding control logic.

LLMs can also participate in the validation process itself. A model can review agent traces, prompts, tool schemas, and source code to classify failures, detect prompt-tool mismatches, extract repeated error patterns from logs, and grade outputs against a rubric. This does not replace deterministic tests or policy checks. It acts as an additional analysis layer for cases where the validation target is partly linguistic or behavioral, such as instruction coverage, output format drift, missing refusal behavior, or divergence between the implemented control flow and the prompt contract.

Prompt and model behavior are version-dependent. When prompts, tools, retrieval pipelines, or model versions change, validation must be repeated against the cases that define acceptable behavior.

In controlled environments, model updates should remain pinned until the updated configuration passes the required validation and regression checks.
