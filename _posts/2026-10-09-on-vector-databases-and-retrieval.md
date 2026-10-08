---
layout: default
title: On Vector Databases and Retrieval
date: 2026-10-09
---

# On Vector Databases and Retrieval

A placeholder post on building retrieval systems for production AI applications.

Milvus is a purpose-built vector database for storing and searching dense embeddings at scale, using approximate nearest neighbor indexes (HNSW, IVF) to keep query latency low even over hundreds of millions of vectors. In contrast, PostgreSQL with the `pgvector` extension lets you keep embeddings alongside relational data in a single system, which simplifies operations at the cost of some scalability.

In practice, a hybrid approach often works well: use PostgreSQL for metadata, transactional guarantees, and small-to-medium embedding collections, and reach for Milvus when the corpus grows large enough that ANN search performance becomes the bottleneck.

More to come on chunking strategies, hybrid search (BM25 + dense), and reranking.
