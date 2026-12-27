"""Turn the raw pictures of scripts/country.ts into what the world loads: python3 scripts/country_pictures.py <folder>"""
import sys
from pathlib import Path
from PIL import Image

folder, public = Path(sys.argv[1]), Path(__file__).parent.parent / 'public'
Image.open(folder / 'town-land.ppm').save(public / 'town-land.jpg', quality=82, optimize=True)
Image.open(folder / 'town-relief.ppm').save(public / 'town-relief.jpg', quality=84, subsampling=0, optimize=True)
