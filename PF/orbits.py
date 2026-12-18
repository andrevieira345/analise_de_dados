"""
Mecânica orbital: dos elementos keplerianos à posição 3D.

Todas as posições são heliocêntricas (Sol na origem), em UA, no referencial
da eclíptica J2000: o plano x-y é o plano da órbita da Terra e o eixo x aponta
para o equinócio de março. É o mesmo referencial dos elementos do NeoWs.

Passos para obter a posição de um corpo numa data:
  1. anomalia média no tempo:   M(t) = M0 + n·(t − epoch)
  2. equação de Kepler:          M = E − e·sin(E)     → E (método de Newton)
  3. posição no plano da órbita: x' = a(cos E − e),  y' = a·√(1−e²)·sin E
  4. rotação para 3D:            ω (no plano), i (inclinação), Ω (nodo)
"""

import numpy as np
import pandas as pd

AU_KM = 149_597_870.7          # 1 UA em km
JD_UNIX_EPOCH = 2440587.5      # Data Juliana de 1970-01-01 00:00 UTC
JD_J2000 = 2451545.0           # Data Juliana de 2000-01-01 12:00 (referência dos planetas)

# Colunas de df_ast necessárias para calcular posições
ORBIT_COLS = ["a_au", "e", "i_deg", "node_deg", "peri_deg", "M_deg", "n_deg_day", "epoch_jd"]


# ----------------------------------------------------------------------------- tempo

def to_jd(date):
    """Converte uma data (texto, datetime ou Timestamp) em Data Juliana."""
    ts = pd.Timestamp(date)
    if ts.tzinfo is not None:
        ts = ts.tz_convert("UTC").tz_localize(None)
    return (ts - pd.Timestamp("1970-01-01")) / pd.Timedelta(days=1) + JD_UNIX_EPOCH


# ----------------------------------------------------------------------------- Kepler

def solve_kepler(M, e, tol=1e-12, max_iter=50):
    """
    Resolve a equação de Kepler  M = E − e·sin(E)  em ordem a E (radianos).

    Não há solução algébrica, por isso usa-se o método de Newton:
        f(E)  = E − e·sin(E) − M
        f'(E) = 1 − e·cos(E)
        E_novo = E − f(E) / f'(E)
    Funciona com arrays (todos os asteroides de uma vez).
    """
    M = np.asarray(M, dtype=float)
    e = np.asarray(e, dtype=float)
    M = np.mod(M + np.pi, 2 * np.pi) - np.pi            # normaliza M para [−π, π)
    E = np.where(e < 0.8, M, np.pi * np.sign(M))         # estimativa inicial
    E = np.where(E == 0, M, E)
    for _ in range(max_iter):
        dE = (E - e * np.sin(E) - M) / (1 - e * np.cos(E))
        E = E - dE
        if np.nanmax(np.abs(dE), initial=0) < tol:
            break
    return E


def _rotate(xp, yp, i, node, peri):
    """Roda coordenadas do plano da órbita (x', y') para a eclíptica (x, y, z). Ângulos em radianos."""
    cO, sO = np.cos(node), np.sin(node)
    cw, sw = np.cos(peri), np.sin(peri)
    ci, si = np.cos(i), np.sin(i)
    x = (cO * cw - sO * sw * ci) * xp + (-cO * sw - sO * cw * ci) * yp
    y = (sO * cw + cO * sw * ci) * xp + (-sO * sw + cO * cw * ci) * yp
    z = (sw * si) * xp + (cw * si) * yp
    return x, y, z


def elements_to_xyz(a, e, i_deg, node_deg, peri_deg, E):
    """Posição (UA) a partir dos elementos e da anomalia excêntrica E (rad)."""
    a, e, E = np.asarray(a, float), np.asarray(e, float), np.asarray(E, float)
    xp = a * (np.cos(E) - e)
    yp = a * np.sqrt(1 - e**2) * np.sin(E)
    return _rotate(xp, yp, np.radians(i_deg), np.radians(node_deg), np.radians(peri_deg))


# ----------------------------------------------------------------------------- asteroides

def drawable(df):
    """Asteroides que é possível desenhar: elementos completos e órbita fechada (e < 1)."""
    return df.dropna(subset=ORBIT_COLS).query("e < 1")


def positions(df, date):
    """
    Posição de cada asteroide numa data.

    df   -- tabela de asteroides (precisa das colunas ORBIT_COLS)
    date -- data (ex.: "2029-04-13 21:46")
    Devolve df (só as linhas desenháveis) com as colunas x, y, z (UA) e r_au (distância ao Sol).
    """
    d = drawable(df).copy()
    jd = to_jd(date)
    M = np.radians(d["M_deg"] + d["n_deg_day"] * (jd - d["epoch_jd"]))     # passo 1
    E = solve_kepler(M.to_numpy(), d["e"].to_numpy())                        # passo 2
    x, y, z = elements_to_xyz(d["a_au"], d["e"], d["i_deg"],                # passos 3 e 4
                              d["node_deg"], d["peri_deg"], E)
    d["x"], d["y"], d["z"] = x, y, z
    d["r_au"] = np.sqrt(x**2 + y**2 + z**2)
    return d


def orbit_paths(df, n_points=180):
    """
    Pontos para desenhar a órbita completa de cada asteroide.

    Devolve três arrays (x, y, z) com as órbitas seguidas, separadas por NaN:
    assim o plotly desenha todas as órbitas numa única linha, o que é muito
    mais rápido do que uma linha por asteroide.
    """
    d = drawable(df)
    if d.empty:
        return np.array([]), np.array([]), np.array([])
    E = np.linspace(0, 2 * np.pi, n_points)
    a = d["a_au"].to_numpy()[:, None]
    e = d["e"].to_numpy()[:, None]
    x, y, z = elements_to_xyz(a, e, d["i_deg"].to_numpy()[:, None], d["node_deg"].to_numpy()[:, None],
                              d["peri_deg"].to_numpy()[:, None], E[None, :])
    nan = np.full((len(d), 1), np.nan)
    return (np.hstack([x, nan]).ravel(), np.hstack([y, nan]).ravel(), np.hstack([z, nan]).ravel())


# ----------------------------------------------------------------------------- planetas
# Elementos aproximados (Standish, JPL), válidos 1800–2050, eclíptica J2000.
# Valores em J2000 e taxas por século juliano:
#   a (UA), e, I (°), L longitude média (°), ϖ longitude do periélio (°), Ω nodo (°)

PLANETS = {
    "Mercúrio": ((0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593),
                 (0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081)),
    "Vénus":    ((0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255),
                 (0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418)),
    "Terra":    ((1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0),
                 (0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0)),
    "Marte":    ((1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891),
                 (0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343)),
}


def _planet_elements(name, jd):
    base, rate = PLANETS[name]
    T = (jd - JD_J2000) / 36525                                  # séculos desde J2000
    a, e, I, L, varpi, node = (b + r * T for b, r in zip(base, rate))
    peri = varpi - node                                          # argumento do periélio ω = ϖ − Ω
    M = L - varpi                                                # anomalia média M = L − ϖ
    return a, e, I, node, peri, M


def planet_position(name, date):
    """Posição (x, y, z) em UA de um planeta numa data. (A 'Terra' é o baricentro Terra-Lua.)"""
    a, e, I, node, peri, M = _planet_elements(name, to_jd(date))
    E = solve_kepler(np.radians(M), e)
    x, y, z = elements_to_xyz(a, e, I, node, peri, E)
    return float(x), float(y), float(z)


def planet_path(name, date="2026-06-09", n_points=360):
    """Pontos da órbita completa de um planeta (arrays x, y, z)."""
    a, e, I, node, peri, _ = _planet_elements(name, to_jd(date))
    E = np.linspace(0, 2 * np.pi, n_points)
    return elements_to_xyz(a, e, I, node, peri, E)


def distance_km(p1, p2):
    """Distância entre duas posições (UA) em km."""
    return float(np.linalg.norm(np.subtract(p1, p2)) * AU_KM)


def validate(asteroid, approaches, start="2010-01-01", end="2030-01-01"):
    """
    Compara as distâncias calculadas à Terra com as da NASA, nas datas das aproximações.

    asteroid   -- tabela com uma linha (um asteroide)
    approaches -- tabela de aproximações (df_apr)
    """
    ast_id = asteroid["id"].iloc[0]
    apr = approaches[(approaches["id"] == ast_id) & (approaches["body"] == "Earth")
                     & approaches["date"].between(start, end)]
    rows = []
    for _, a in apr.iterrows():
        p = positions(asteroid, a["date"]).iloc[0]
        calc = distance_km((p.x, p.y, p.z), planet_position("Terra", a["date"]))
        rows.append({"date": a["date"], "nasa_km": a["miss_km"], "calculado_km": calc,
                     "erro_km": calc - a["miss_km"], "erro_pct": (calc - a["miss_km"]) / a["miss_km"] * 100})
    return pd.DataFrame(rows).round(1)


if __name__ == "__main__":
    from filters import DATA_LOC, filter_asteroids

    df_ast = pd.read_parquet(DATA_LOC / "asteroids.parquet")
    df_apr = pd.read_parquet(DATA_LOC / "approaches.parquet")

    pd.options.display.float_format = "{:,.1f}".format
    for nome in ["apophis", "geographos"]:
        ast = filter_asteroids(df_ast, name_search=nome)
        print(f"\n{ast['name'].iloc[0]}")
        print(validate(ast, df_apr).to_string(index=False))