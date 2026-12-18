"""
Exporta os asteroides para a visualização 3D (index.html).

Lê as tabelas limpas, aplica filter_asteroids() e escreve scene.js:
um ficheiro JavaScript com os elementos orbitais e as aproximações à Terra.
O browser calcula as posições a partir destes elementos (equação de Kepler),
por isso não é preciso exportar posições para cada data.

Uso (na pasta do projeto):
    python export_scene.py                       # todos os asteroides desenháveis
    python export_scene.py --pha                 # só PHAs
    python export_scene.py --min-diameter 0.05   # só com diâmetro >= 50 m
    python export_scene.py --max 20000           # no máximo 20 000 (os maiores)
"""

import argparse
import json
from pathlib import Path

import pandas as pd

from filters import DATA_LOC, filter_asteroids

OUT_DIR = Path(__file__).resolve().parent
JD_UNIX_EPOCH = 2440587.5

ORBIT_COLS = ["a_au", "e", "i_deg", "node_deg", "peri_deg", "M_deg", "n_deg_day", "epoch_jd"]
CLASS_CODES = {"IEO": 0, "ATE": 1, "APO": 2, "AMO": 3}     # índice usado no index.html


def to_jd(dates):
    """Série de datetimes -> Data Juliana (float)."""
    return (dates - pd.Timestamp("1970-01-01")) / pd.Timedelta(days=1) + JD_UNIX_EPOCH


def col(series, decimals=None):
    """Converte uma coluna numa lista JSON (NaN -> null), com arredondamento opcional."""
    s = series.round(decimals) if decimals is not None else series
    return [None if pd.isna(v) else (v.item() if hasattr(v, "item") else v) for v in s]


def build_scene(df_ast, df_apr, pha=False, min_diameter=None, max_count=None,
                apr_years=(1990, 2060), apr_max_ld=30):
    # 1. filtros (as mesmas funções usadas no notebook)
    ast = filter_asteroids(
        df_ast,
        hazardous_only=pha,
        diameter_range=(min_diameter, float("inf")) if min_diameter else None,
    )

    # 2. só os desenháveis: elementos completos, órbita fechada (e < 1) e classe conhecida
    ast = ast.dropna(subset=ORBIT_COLS)
    ast = ast[(ast["e"] < 1) & ast["orbit_class"].isin(list(CLASS_CODES))]

    # 3. limite opcional: mantém os maiores
    if max_count:
        ast = ast.sort_values("diameter_km", ascending=False, na_position="last").head(max_count)
    ast = ast.reset_index(drop=True)

    # 4. aproximações à Terra destes asteroides (só as relevantes, para o ficheiro não ficar enorme)
    index_of = pd.Series(ast.index, index=ast["id"])
    apr = df_apr[(df_apr["body"] == "Earth")
                 & df_apr["id"].isin(ast["id"])
                 & df_apr["date"].dt.year.between(*apr_years)
                 & (df_apr["miss_lunar"] <= apr_max_ld)].sort_values("date")

    scene = {
        "meta": {
            "generated": pd.Timestamp.now().isoformat(timespec="seconds"),
            "count": len(ast),
            "filters": {"pha": pha, "min_diameter_km": min_diameter, "max": max_count},
            "approaches": {"years": list(apr_years), "max_ld": apr_max_ld, "count": len(apr)},
        },
        "asteroids": {
            "id": ast["id"].tolist(),
            "name": ast["name"].fillna("").tolist(),
            "cls": ast["orbit_class"].map(CLASS_CODES).tolist(),
            "pha": ast["is_pha"].astype(int).tolist(),
            "sentry": ast["is_sentry"].astype(int).tolist(),
            "d_m": col(ast["diameter_km"] * 1000, 1),
            "moid": col(ast["moid_au"], 5),
            "unc": col(ast["uncertainty"].astype("float")),
            "a": col(ast["a_au"], 7),
            "e": col(ast["e"], 7),
            "i": col(ast["i_deg"], 5),
            "node": col(ast["node_deg"], 5),
            "peri": col(ast["peri_deg"], 5),
            "M": col(ast["M_deg"], 5),
            "n": col(ast["n_deg_day"], 9),
            "epoch": col(ast["epoch_jd"], 2),
        },
        "approaches": {
            "idx": apr["id"].map(index_of).tolist(),
            "jd": col(to_jd(apr["date"]), 4),
            "km": col(apr["miss_km"], 0),
            "ld": col(apr["miss_lunar"], 3),
            "v": col(apr["velocity_kms"], 2),
        },
    }
    return scene


def main():
    p = argparse.ArgumentParser(description="Exporta asteroides para a visualização 3D.")
    p.add_argument("--pha", action="store_true", help="só asteroides potencialmente perigosos")
    p.add_argument("--min-diameter", type=float, default=None, help="diâmetro mínimo em km")
    p.add_argument("--max", type=int, default=None, help="número máximo de asteroides (os maiores)")
    p.add_argument("--max-ld", type=float, default=30, help="distância máxima das aproximações (LD)")
    p.add_argument("--out", default=str(OUT_DIR / "scene.js"), help="ficheiro de saída")
    args = p.parse_args()

    df_ast = pd.read_parquet(DATA_LOC / "asteroids.parquet")
    df_apr = pd.read_parquet(DATA_LOC / "approaches.parquet")

    scene = build_scene(df_ast, df_apr, pha=args.pha, min_diameter=args.min_diameter,
                        max_count=args.max, apr_max_ld=args.max_ld)

    # .js (e não .json) para o index.html funcionar aberto diretamente do disco, sem servidor
    text = "window.SCENE = " + json.dumps(scene, ensure_ascii=False, separators=(",", ":")) + ";\n"
    Path(args.out).write_text(text, encoding="utf-8")

    m = scene["meta"]
    print(f"{m['count']:,} asteroides e {m['approaches']['count']:,} aproximações -> {args.out} "
          f"({len(text) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
