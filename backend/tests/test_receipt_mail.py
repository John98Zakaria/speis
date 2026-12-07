import re

import pytest

from tests.conftest import MakeUser
from tests.stock_helpers import Home


@pytest.fixture
async def anna(make_user: MakeUser) -> Home:
    return await Home.of(await make_user("Anna"))


async def receipt_address(home: Home) -> str:
    response = await home.client.get(f"/api/households/{home.id}/receipt-address")
    assert response.status_code == 200
    return response.json()["address"]


async def test_a_household_gets_one_receipt_address_on_first_view(
    anna: Home, make_user: MakeUser
) -> None:
    ben = await Home.of(await make_user("Ben"))

    address = await receipt_address(anna)

    assert re.fullmatch(r"bon-[0-9a-hjkmnp-tv-z]{12}@bon\.speis\.test", address)
    assert await receipt_address(anna) == address
    assert await receipt_address(ben) != address


async def test_a_new_receipt_address_replaces_the_old_one(anna: Home) -> None:
    old = await receipt_address(anna)

    response = await anna.client.post(f"/api/households/{anna.id}/receipt-address")

    assert response.status_code == 200
    assert response.json()["address"] != old
    assert await receipt_address(anna) == response.json()["address"]
