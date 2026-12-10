# Receipts of stores without rules of their own

Hand-written texts, not real receipts, for the rules in `speis/receipts/generic.py`. `tests/test_generic.py` checks them, and `scripts/generic_receipts.py` prints how those rules alone read these and the real corpus.

- `receipts/<store>/`: a receipt laid out the way that store prints it, as `receipt.txt` with the rows it must give in `expected.json`, like the corpus.
- `not/*.txt`: text with amounts that is no receipt. The rules must refuse each.
