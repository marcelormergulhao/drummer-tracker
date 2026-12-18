#!/usr/bin/env python3
"""Deterministic Graphify AST extractor for Drummer Tracker architecture docs & PR diffs."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from graphify.analyze import god_nodes, suggest_questions, surprising_connections
from graphify.build import build_from_json
from graphify.cluster import cluster, score_all
from graphify.export import to_json
from graphify.extract import extract
from graphify.report import generate

SCAN_DIRS = ("src", "e2e")
ALLOWED_SUFFIXES = {".ts", ".tsx"}


def collect_ts_files(root: Path) -> list[Path]:
    files: list[Path] = []
    for rel_dir in SCAN_DIRS:
        base = root / rel_dir
        if not base.exists():
            continue
        for path in sorted(base.rglob("*")):
            if path.is_file() and path.suffix in ALLOWED_SUFFIXES:
                files.append(path)
    return files


def normalize_path(raw: str | None) -> str:
    if not raw:
        return ""
    return raw.replace("\\", "/").lstrip("./")


def build_label_map(graph, communities: dict[int, list[str]]) -> dict[int, str]:
    labels: dict[int, str] = {}
    for cid, members in communities.items():
        dirs: dict[str, int] = {}
        for nid in members:
            src = normalize_path(graph.nodes[nid].get("source_file"))
            if not src:
                continue
            parts = src.split("/")
            bucket = "/".join(parts[:2]) if len(parts) > 1 else parts[0]
            dirs[bucket] = dirs.get(bucket, 0) + 1
        top = sorted(dirs.items(), key=lambda kv: (-kv[1], kv[0]))
        labels[cid] = f"{top[0][0]} cluster" if top else f"Community {cid}"
    return labels


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract deterministic Graphify AST graph.")
    parser.add_argument("--root", required=True, help="Repository or worktree root directory")
    parser.add_argument("--out", required=True, help="Output JSON path for normalized graph")
    parser.add_argument(
        "--write-graphify-out",
        default="",
        help="Optional directory to also write graph.json and GRAPH_REPORT.md",
    )
    parser.add_argument("--use-cache", action="store_true", help="Enable Graphify AST cache under root")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    files = collect_ts_files(root)
    if not files:
        # Base branch may predate src/ (e.g. initial docs-only main); emit an empty graph cleanly.
        empty_payload = {
            "root": str(root),
            "fileCount": 0,
            "nodes": [],
            "edges": [],
            "godNodes": [],
            "communities": [],
        }
        out_path = Path(args.out).resolve()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(empty_payload, indent=2), encoding="utf-8")
        return 0

    cache_root = root if args.use_cache else None
    raw = extract(files, cache_root=cache_root, root=root)
    G = build_from_json(raw, root=str(root), directed=True)

    communities = cluster(G) if G.number_of_nodes() > 0 else {}
    cohesion = score_all(G, communities) if communities else {}
    gods = god_nodes(G) if G.number_of_nodes() > 0 else []
    surprises = surprising_connections(G, communities) if communities else []
    labels = build_label_map(G, communities)

    node_community: dict[str, int] = {}
    for cid, members in communities.items():
        for nid in members:
            node_community[nid] = int(cid)

    if args.write_graphify_out:
        out_dir = Path(args.write_graphify_out).resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        to_json(G, communities, str(out_dir / "graph.json"), force=True, community_labels=labels)
        detection = {
            "total_files": len(files),
            "total_words": 0,
            "files": {"code": [str(f.relative_to(root)).replace("\\", "/") for f in files]},
        }
        questions = suggest_questions(G, communities, labels) if communities else []
        report = generate(
            G,
            communities,
            cohesion,
            labels,
            gods,
            surprises,
            detection,
            {"input": 0, "output": 0},
            str(root),
            suggested_questions=questions,
        )
        (out_dir / "GRAPH_REPORT.md").write_text(report, encoding="utf-8")

    payload = {
        "root": str(root),
        "fileCount": len(files),
        "nodes": [
            {
                "id": nid,
                "label": data.get("label", nid),
                "sourceFile": normalize_path(data.get("source_file")),
                "sourceLocation": data.get("source_location", ""),
                "fileType": data.get("file_type", "code"),
                "community": node_community.get(nid, -1),
                "communityLabel": labels.get(node_community.get(nid, -1), "Unclustered"),
            }
            for nid, data in sorted(G.nodes(data=True), key=lambda kv: kv[0])
        ],
        "edges": [
            {
                "source": src,
                "target": dst,
                "relation": data.get("relation", ""),
            }
            for src, dst, data in sorted(
                G.edges(data=True), key=lambda e: (e[0], e[1], e[2].get("relation", ""))
            )
        ],
        "godNodes": [
            {
                "id": g.get("id", ""),
                "label": g.get("label", ""),
                "edges": g.get("edges", 0),
                "sourceFile": normalize_path(G.nodes[g["id"]].get("source_file"))
                if g.get("id") in G.nodes
                else "",
            }
            for g in gods[:10]
        ],
        "communities": [
            {"id": int(cid), "label": labels.get(cid, f"Community {cid}"), "size": len(members)}
            for cid, members in sorted(communities.items(), key=lambda kv: (-len(kv[1]), kv[0]))
        ],
    }

    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
