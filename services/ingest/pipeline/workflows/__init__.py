"""The local model's workflows, one module a task. Importing this registers them all.

A new version is a new function in its task's module, registered with what changed and why. A
version in use is never edited: its results are on record under its name, so a change is a new
version, measured in the sandbox against the one in use before `active.json` points at it.
"""
from workflows import classroom, compose, form, frontier, graphqa, identity, partition, segment, tutor, unit  # noqa: F401
