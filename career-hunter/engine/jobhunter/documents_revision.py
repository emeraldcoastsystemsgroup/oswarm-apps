"""The revision of how Career writes a job's documents, which only a change to that writing moves."""

#: Bump only when how a job's documents are written changes: a writing pass, a prompt, a template or a check the
#: documents go through. A release that changes nothing about the documents leaves it as it is. Every packet made
#: before a bump is then written again before Fill in several approves it; one that records no revision counts as 1.
DOCUMENTS_REVISION = 2
