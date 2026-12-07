"""Receipt mail: household addresses and what a mail carries. Pure: no database, no network."""

import secrets

from speis.households.invites import ALPHABET

ADDRESS_PREFIX = "bon-"
# 60 bits: no one finds an address by guessing, and it still fits on one line of a phone.
ADDRESS_LENGTH = 12


def new_address() -> str:
    """The local part of a household's receipt address, such as `bon-k7m2xq4hd9wc`."""
    return ADDRESS_PREFIX + "".join(secrets.choice(ALPHABET.lower()) for _ in range(ADDRESS_LENGTH))
