import uuid

import pytest
from litestar.testing import AsyncTestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from speis.config import Settings
from tests.conftest import FakeGoogle, MakeUser, main_household, sign_in


async def test_first_sign_in_creates_a_main_household(make_user: MakeUser) -> None:
    anna = await make_user("Anna")

    me = (await anna.get("/api/me")).json()
    household = (await anna.get(f"/api/households/{me['main_household_id']}")).json()

    assert me["households"] == [
        {
            "id": me["main_household_id"],
            "name": "Haushalt von Anna",
            "role": "owner",
            "notify_expiry": True,
            "member_count": 1,
        }
    ]
    assert [(loc["name"], loc["kind"]) for loc in household["locations"]] == [
        ("Kühlschrank", "fridge"),
        ("Gefrierfach", "freezer"),
        ("Vorratskammer", "pantry"),
    ]
    assert [m["display_name"] for m in household["members"]] == ["Anna"]


async def test_default_locations_follow_the_browser_language(make_user: MakeUser) -> None:
    ben = await make_user("Ben", locale="en")

    household = (await ben.get(f"/api/households/{await main_household(ben)}")).json()

    assert household["name"] == "Ben's household"
    assert [loc["name"] for loc in household["locations"]] == ["Fridge", "Freezer", "Pantry"]


async def test_signing_in_again_keeps_the_same_household(
    client: AsyncTestClient, fake_google: FakeGoogle
) -> None:
    await sign_in(client, fake_google)
    first = (await client.get("/api/me")).json()

    await sign_in(client, fake_google)
    second = (await client.get("/api/me")).json()

    assert second["main_household_id"] == first["main_household_id"]
    assert len(second["households"]) == 1


@pytest.mark.parametrize(
    "path",
    [
        "",
        "/stock",
        "/foods",
        "/foods/search?q=milch",
        "/events",
        "/stats",
        "/barcodes",
        "/barcodes/4006381333931/resolve",
    ],
)
async def test_another_households_routes_are_not_found(make_user: MakeUser, path: str) -> None:
    anna = await make_user("Anna")
    mallory = await make_user("Mallory")
    household_id = await main_household(anna)

    assert (await mallory.get(f"/api/households/{household_id}{path}")).status_code == 404
    assert (await mallory.get(f"/api/households/{uuid.uuid4()}{path}")).status_code == 404


async def test_a_command_to_another_household_is_not_found(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    mallory = await make_user("Mallory")

    response = await mallory.post(f"/api/households/{await main_household(anna)}/commands", json=[])

    assert response.status_code == 404


async def invite(owner: AsyncTestClient) -> str:
    response = await owner.post(f"/api/households/{await main_household(owner)}/invites")
    assert response.status_code == 201
    return response.json()["code"]


async def test_an_invite_lets_a_second_person_join(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    ben = await make_user("Ben")
    household_id = await main_household(anna)
    code = await invite(anna)

    preview = (await ben.get(f"/api/invites/{code}")).json()
    accepted = await ben.post(f"/api/invites/{code}/accept")

    assert preview | {"expires_at": None} == {
        "household_id": household_id,
        "household_name": "Haushalt von Anna",
        "invited_by": "Anna",
        "expires_at": None,
        "already_member": False,
    }
    assert accepted.status_code == 201
    assert accepted.json()["role"] == "member"
    household = (await ben.get(f"/api/households/{household_id}")).json()
    assert [m["display_name"] for m in household["members"]] == ["Anna", "Ben"]
    ben_me = (await ben.get("/api/me")).json()
    assert ben_me["main_household_id"] != household_id
    assert len(ben_me["households"]) == 2


async def test_an_invite_code_is_forgiving_about_case_and_dashes(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    ben = await make_user("Ben")
    code = await invite(anna)

    response = await ben.post(f"/api/invites/{code.replace('-', '').lower()}/accept")

    assert response.status_code == 201


async def test_an_invite_works_only_once(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    ben = await make_user("Ben")
    carol = await make_user("Carol")
    code = await invite(anna)
    await ben.post(f"/api/invites/{code}/accept")

    assert (await carol.get(f"/api/invites/{code}")).status_code == 404
    assert (await carol.post(f"/api/invites/{code}/accept")).status_code == 404


async def test_an_expired_invite_is_not_found(make_user: MakeUser, settings: Settings) -> None:
    anna = await make_user("Anna")
    ben = await make_user("Ben")
    code = await invite(anna)
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as connection:
        await connection.execute(
            text("update invites set expires_at = now() - interval '1 second'")
        )
    await engine.dispose()

    assert (await ben.post(f"/api/invites/{code}/accept")).status_code == 404


async def test_only_an_owner_can_invite_and_rename(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    ben = await make_user("Ben")
    household_id = await main_household(anna)
    await ben.post(f"/api/invites/{await invite(anna)}/accept")

    assert (await ben.post(f"/api/households/{household_id}/invites")).status_code == 403
    rename = await ben.patch(f"/api/households/{household_id}", json={"name": "Bens"})
    assert rename.status_code == 403
    renamed = await anna.patch(f"/api/households/{household_id}", json={"name": "Zuhause"})
    assert renamed.json()["name"] == "Zuhause"


async def test_a_member_can_make_another_household_their_main(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    ben = await make_user("Ben")
    household_id = await main_household(anna)
    await ben.post(f"/api/invites/{await invite(anna)}/accept")

    response = await ben.put("/api/me", json={"main_household_id": household_id})

    assert response.json()["main_household_id"] == household_id
    other = await ben.put("/api/me", json={"main_household_id": str(uuid.uuid4())})
    assert other.status_code == 404


async def test_leaving_the_main_household_falls_back_to_another(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    ben = await make_user("Ben")
    own_household = await main_household(ben)
    household_id = await main_household(anna)
    ben_id = (await ben.get("/api/me")).json()["id"]
    await ben.post(f"/api/invites/{await invite(anna)}/accept")
    await ben.put("/api/me", json={"main_household_id": household_id})

    response = await ben.delete(f"/api/households/{household_id}/members/{ben_id}")

    assert response.status_code == 204
    assert (await ben.get("/api/me")).json()["main_household_id"] == own_household
    assert (await ben.get(f"/api/households/{household_id}")).status_code == 404


async def test_membership_rules_for_leaving_and_removing(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    ben = await make_user("Ben")
    carol = await make_user("Carol")
    household_id = await main_household(anna)
    anna_id = (await anna.get("/api/me")).json()["id"]
    carol_id = (await carol.get("/api/me")).json()["id"]
    for person in (ben, carol):
        await person.post(f"/api/invites/{await invite(anna)}/accept")
    members = f"/api/households/{household_id}/members"

    assert (await ben.delete(f"{members}/{carol_id}")).status_code == 403
    last_owner = await anna.delete(f"{members}/{anna_id}")
    assert (last_owner.status_code, last_owner.json()["detail"]) == (409, "last_owner")
    assert (await anna.delete(f"{members}/{carol_id}")).status_code == 204
    assert (await carol.get(f"/api/households/{household_id}")).status_code == 404


async def test_the_only_household_cannot_be_left(make_user: MakeUser) -> None:
    anna = await make_user("Anna")
    me = (await anna.get("/api/me")).json()

    response = await anna.delete(f"/api/households/{me['main_household_id']}/members/{me['id']}")

    assert (response.status_code, response.json()["detail"]) == (409, "only_household")


async def test_a_new_household_belongs_to_its_creator(make_user: MakeUser) -> None:
    anna = await make_user("Anna")

    created = await anna.post("/api/households", json={"name": "Ferienhaus"})

    assert created.status_code == 201
    assert created.json()["role"] == "owner"
    assert len(created.json()["locations"]) == 3
    me = (await anna.get("/api/me")).json()
    assert [h["name"] for h in me["households"]] == ["Haushalt von Anna", "Ferienhaus"]
