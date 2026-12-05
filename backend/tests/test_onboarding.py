from tests.conftest import MakeUser


async def test_a_new_user_is_not_onboarded_until_they_say_so(make_user: MakeUser) -> None:
    anna = await make_user("Anna")

    before = (await anna.get("/api/me")).json()
    after = (await anna.put("/api/me", json={"onboarded": True})).json()
    ignored = (await anna.put("/api/me", json={"onboarded": False})).json()

    assert (before["onboarded"], after["onboarded"], ignored["onboarded"]) == (False, True, True)


async def test_the_daily_reminder_time_is_hours_and_minutes(make_user: MakeUser) -> None:
    anna = await make_user("Anna")

    default = (await anna.get("/api/me")).json()["digest_time"]
    changed = (await anna.put("/api/me", json={"digest_time": "17:30"})).json()
    seconds = await anna.put("/api/me", json={"digest_time": "17:30:42"})

    assert (default, changed["digest_time"], seconds.status_code) == ("08:00", "17:30", 400)
