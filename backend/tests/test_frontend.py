from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from litestar.testing import AsyncTestClient

from speis.app import create_app
from speis.config import Settings
from tests.conftest import PUBLIC_URL

INDEX = "<!doctype html><title>Speis</title>"


@pytest.fixture
async def site(
    settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[AsyncTestClient]:
    static = tmp_path / "static"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text(INDEX)
    (static / "sw.js").write_text("self.addEventListener('install', () => {})")
    (static / "manifest.webmanifest").write_text('{"name": "Speis"}')
    (static / "assets" / "index-Bx7f3k2a.js").write_text("console.log('app')")
    monkeypatch.chdir(tmp_path)
    async with AsyncTestClient(app=create_app(settings), base_url=PUBLIC_URL) as client:
        yield client


@pytest.mark.parametrize("path", ["/", "/scanner-test", "/h/123/add"])
async def test_client_routes_get_the_app_shell(site: AsyncTestClient, path: str) -> None:
    response = await site.get(path)

    assert response.status_code == 200
    assert response.text == INDEX
    assert response.headers["cache-control"] == "no-cache"


async def test_service_worker_is_never_cached(site: AsyncTestClient) -> None:
    response = await site.get("/sw.js")

    assert response.status_code == 200
    assert "addEventListener" in response.text
    assert response.headers["cache-control"] == "no-cache"


async def test_manifest_has_its_media_type(site: AsyncTestClient) -> None:
    response = await site.get("/manifest.webmanifest")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/manifest+json")


async def test_hashed_assets_are_immutable(site: AsyncTestClient) -> None:
    response = await site.get("/assets/index-Bx7f3k2a.js")

    assert response.status_code == 200
    assert "immutable" in response.headers["cache-control"]


@pytest.mark.parametrize("path", ["/api", "/api/unknown", "/api/auth/unknown"])
async def test_unknown_api_paths_are_not_the_app_shell(site: AsyncTestClient, path: str) -> None:
    response = await site.get(path)

    assert response.status_code == 404
    assert response.text != INDEX


@pytest.mark.parametrize("path", ["/.env", "/.git/config", "/h/123/.env", "/.well-known/x"])
async def test_dotfiles_are_not_the_app_shell(site: AsyncTestClient, path: str) -> None:
    response = await site.get(path)

    assert response.status_code == 404
    assert response.text != INDEX
