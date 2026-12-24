import json
import re
import urllib.request
import urllib.parse
import time

COLLECTION_MAP = {
    "DC Comics": "DC Comics",
    "DC Absoluto": "Absolute DC",
    "Marvel Comics": "Marvel Comics",
    "Marvel Drive": "Marvel Archive",
    "X-Men Clássico": "Classic X-Men",
    "X-Men Especial": "X-Men Specials",
}

# Curated comic-book title / hero glossary (applied before & after translation)
GLOSSARY = [
    (r"\bArlequina\b", "Harley Quinn"),
    (r"\bAves de Rapina\b", "Birds of Prey"),
    (r"\bMulher[- ]Maravilha\b", "Wonder Woman"),
    (r"\bMulher[- ]Gato\b", "Catwoman"),
    (r"\bMulher[- ]Hulk\b", "She-Hulk"),
    (r"\bMulher[- ]Aranha\b", "Spider-Woman"),
    (r"\bMulher[- ]Invisível\b", "Invisible Woman"),
    (r"\bHera Venenosa\b", "Poison Ivy"),
    (r"\bArqueiro Verde\b", "Green Arrow"),
    (r"\bLanterna Verde\b", "Green Lantern"),
    (r"\bCaçador de Marte\b", "Martian Manhunter"),
    (r"\bLiga da Justiça\b", "Justice League"),
    (r"\bEsquadrão Suicida\b", "Suicide Squad"),
    (r"\bNovos Titãs\b", "New Teen Titans"),
    (r"\bOs Novos 52\b", "The New 52"),
    (r"\bCoringa\b", "Joker"),
    (r"\bExterminador\b", "Deathstroke"),
    (r"\bAsa Noturna\b", "Nightwing"),
    (r"\bCapuz Vermelho\b", "Red Hood"),
    (r"\bCapitão América\b", "Captain America"),
    (r"\bCapitã Marvel\b", "Captain Marvel"),
    (r"\bHomem de Ferro\b", "Iron Man"),
    (r"\bHomem[- ]Aranha\b", "Spider-Man"),
    (r"\bHomem[- ]Formiga\b", "Ant-Man"),
    (r"\bHomem[- ]Coisa\b", "Man-Thing"),
    (r"\bHomem[- ]Múltiplo\b", "Multiple Man"),
    (r"\bHomem de Gelo\b", "Iceman"),
    (r"\bViúva Negra\b", "Black Widow"),
    (r"\bPantera Negra\b", "Black Panther"),
    (r"\bGavião Arqueiro\b", "Hawkeye"),
    (r"\bFeiticeira Escarlate\b", "Scarlet Witch"),
    (r"\bDoutor Estranho\b", "Doctor Strange"),
    (r"\bDoutor Destino\b", "Doctor Doom"),
    (r"\bSurfista Prateado\b", "Silver Surfer"),
    (r"\bMotoqueiro Fantasma\b", "Ghost Rider"),
    (r"\bDemolidor\b", "Daredevil"),
    (r"\bJusticeiro\b", "Punisher"),
    (r"\bCavaleiro da Lua\b", "Moon Knight"),
    (r"\bPunho de Ferro\b", "Iron Fist"),
    (r"\bVingadores\b", "Avengers"),
    (r"\bOs Vingadores\b", "The Avengers"),
    (r"\bQuarteto Fantástico\b", "Fantastic Four"),
    (r"\bGuardiões da Galáxia\b", "Guardians of the Galaxy"),
    (r"\bInumanos\b", "Inhumans"),
    (r"\bEternos\b", "Eternals"),
    (r"\bDefensores\b", "Defenders"),
    (r"\bNovos Mutantes\b", "New Mutants"),
    (r"\bFabulosos X-Men\b", "Uncanny X-Men"),
    (r"\bNovíssimos X-Men\b", "All-New X-Men"),
    (r"\bJovens X-Men\b", "Young X-Men"),
    (r"\bJovens Vingadores\b", "Young Avengers"),
    (r"\bTempestade\b", "Storm"),
    (r"\bVampira\b", "Rogue"),
    (r"\bNoturno\b", "Nightcrawler"),
    (r"\bCiclope\b", "Cyclops"),
    (r"\bFera\b", "Beast"),
    (r"\bFênix Negra\b", "Dark Phoenix"),
    (r"\bFênix\b", "Phoenix"),
    (r"\bMercúrio\b", "Quicksilver"),
    (r"\bMística\b", "Mystique"),
    (r"\bDentes de Sabre\b", "Sabretooth"),
    (r"\bFanático\b", "Juggernaut"),
    (r"\bDuende Verde\b", "Green Goblin"),
    (r"\bRei do Crime\b", "Kingpin"),
    (r"\bCavaleiro Negro\b", "Black Knight"),
    (r"\bSoldado Invernal\b", "Winter Soldier"),
    (r"\bGuerra Civil\b", "Civil War"),
    (r"\bGuerras Secretas\b", "Secret Wars"),
    (r"\bInvasão Secreta\b", "Secret Invasion"),
    (r"\bDinastia M\b", "House of M"),
    (r"\bEra do Apocalipse\b", "Age of Apocalypse"),
    (r"\bA Era do Apocalypse\b", "Age of Apocalypse"),
    (r"\bDias de um Futuro Esquecido\b", "Days of Future Past"),
    (r"\bAniquilação\b", "Annihilation"),
    (r"\bAbsoluto\b", "Absolute"),
    (r"\bAbsoluta\b", "Absolute"),
    (r"\bEdições Avulsas\b", "Single Issues"),
    (r"\bCapítulo\b", "Chapter"),
    (r"\bCapitulo\b", "Chapter"),
    (r"\bEdição\b", "Issue"),
    (r"\bEspecial\b", "Special"),
    (r"\bEspeciais\b", "Specials"),
    (r"\bAnual\b", "Annual"),
    (r"\bVolume\b", "Volume"),
    (r"\bLivro\b", "Book"),
    (r"\bParte\b", "Part"),
]

def apply_glossary(text):
    out = text
    for pat, repl in GLOSSARY:
        out = re.sub(pat, repl, out, flags=re.IGNORECASE)
    return out

def gtranslate_batch(strings):
    if not strings:
        return {}
    mapping = {}
    batch = []
    batch_len = 0

    def flush(items):
        joined = "\n".join(items)
        url = (
            "https://translate.googleapis.com/translate_a/single?client=gtx"
            "&sl=pt&tl=en&dt=t&q=" + urllib.parse.quote(joined)
        )
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=15) as r:
                    data = json.loads(r.read().decode("utf-8"))
                translated = "".join(seg[0] for seg in data[0] if seg and seg[0])
                lines = translated.split("\n")
                if len(lines) == len(items):
                    for src, dst in zip(items, lines):
                        mapping[src] = dst.strip()
                    return
                break
            except Exception as e:
                time.sleep(0.5 * (attempt + 1))
        # Fallback: keep glossary-applied version
        for src in items:
            mapping[src] = src

    for s in strings:
        if batch and batch_len + len(s) + 1 > 2800:
            flush(batch)
            batch = []
            batch_len = 0
        batch.append(s)
        batch_len += len(s) + 1
    if batch:
        flush(batch)
    return mapping

with open("/home/antigravity/stfu911/comic-vault-en/catalog.json", encoding="utf-8") as f:
    cat = json.load(f)

# Collect unique series titles & arcs to translate cleanly in batches
unique_titles = set()
unique_arcs = set()
for col in cat["collections"]:
    col["name"] = COLLECTION_MAP.get(col["name"], col["name"])
    for ser in col["series"]:
        ser["ptTitle"] = ser["title"]
        unique_titles.add(apply_glossary(ser["title"]))
        for iss in ser["issues"]:
            if iss.get("arc"):
                unique_arcs.add(apply_glossary(iss["arc"]))

print(f"Translating {len(unique_titles)} unique series titles and {len(unique_arcs)} arcs...", flush=True)
title_map = gtranslate_batch(sorted(unique_titles))
arc_map = gtranslate_batch(sorted(unique_arcs))

def clean_english_issue(name):
    # Preserve extension so isArchiveIssue() still detects .cbr/.cbz/.zip/.7z/.pdf!
    m = re.search(r'(\.(?:pdf|cbz|cbr|cbt|zip|rar|7z))$', name, re.I)
    ext = m.group(1) if m else ""
    stem = name[:-len(ext)] if ext else name
    stem = apply_glossary(stem)
    # Common issue-level Portuguese words
    stem = re.sub(r'\bPrólogo\b', 'Prologue', stem, flags=re.I)
    stem = re.sub(r'\bEpílogo\b', 'Epilogue', stem, flags=re.I)
    stem = re.sub(r'\bCréditos ao\b', 'Credits to', stem, flags=re.I)
    return stem + ext

for col in cat["collections"]:
    for ser in col["series"]:
        gl = apply_glossary(ser["title"])
        en_title = title_map.get(gl, gl)
        # Re-apply glossary to catch any awkward literal translations
        en_title = apply_glossary(en_title)
        ser["title"] = en_title
        for iss in ser["issues"]:
            if iss.get("arc"):
                ga = apply_glossary(iss["arc"])
                iss["arc"] = apply_glossary(arc_map.get(ga, ga))
            iss["ptName"] = iss["name"]
            iss["name"] = clean_english_issue(iss["name"])

with open("/home/antigravity/stfu911/comic-vault-en/catalog.json", "w", encoding="utf-8") as f:
    json.dump(cat, f, ensure_ascii=False, separators=(",", ":"))

print("Sample translated series:")
for col in cat["collections"]:
    print(f"  [{col['name']}]")
    for s in col["series"][:3]:
        print(f"    {s['ptTitle']}  -->  {s['title']}")
