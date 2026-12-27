"""Turn the raw pictures of scripts/terrain.mjs into what the world loads: python3 scripts/terrain_pictures.py <folder>"""
import sys
from pathlib import Path
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
folder, public = Path(sys.argv[1]), Path(__file__).parent.parent / 'public'
colour = Image.open(folder / 'land-colour.ppm')
colour.save(public / 'land-colour.jpg', quality=82, optimize=True)
colour.resize((2048, 2048), Image.LANCZOS).save(public / 'land-colour-small.jpg', quality=82, optimize=True)
Image.open(folder / 'land-relief.ppm').save(public / 'land-relief.jpg', quality=84, subsampling=0, optimize=True)
