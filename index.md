---
layout: default
title: Home
---

<img class="profile" src="https://via.placeholder.com/150" alt="Phạm Nguyễn Hải Long">

# Phạm Nguyễn Hải Long

I am an AI Engineer at Marvell Technology, working on machine learning models for circuit schematic understanding and Electronic Design Automation. Previously, I studied Computer Science at the University of Science, VNU-HCM. [GitHub](#) | [LinkedIn](#) | [CV](#)

### Projects & Research

- **MedsightAI** — Medical imaging platform for lung abnormality detection. Re-engineered the research framework and developed the retrieval backbone using ConvNeXt V2. (Top 30, Data for Life Challenge). [Demo/Code](#)
- **ChatGOV** — Public service chatbot architecture providing government administrative procedure information. (First Place, UpYouth Tech Builder Challenge 2025). [Link](#)
- **ArkedMind SAT Platform** — Dynamic SAT Math question generator system utilizing LLMs, LaTeX/TikZ rendering engines, and FastAPI. [Link](#)
- **NoteUS** — AI-powered smart notebook generating mindmaps, flashcards, and active recall study tests. [Link](#)

### Recent Writings

<ul>
{% for post in site.posts %}
  <li>{{ post.date | date: "%Y-%m-%d" }} - <a href="{{ post.url | relative_url }}">{{ post.title }}</a></li>
{% endfor %}
</ul>
