from pathlib import Path
from playwright.sync_api import sync_playwright
p=Path('outputs/film4k/新版章节播放器.html').resolve()
with sync_playwright() as x:
 b=x.chromium.launch(channel='chrome',headless=True);pg=b.new_page();pg.goto(p.as_uri());pg.locator('video').wait_for();print('buttons',pg.locator('nav button').count(),'title',pg.locator('h2').inner_text());pg.locator('input').fill('单价');print('search',pg.locator('nav button').count());b.close()
