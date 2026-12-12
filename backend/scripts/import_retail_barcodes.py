"""Publish a complete barcode snapshot to the PostgreSQL database selected by DATABASE_URL."""

import argparse
import asyncio
import gzip
import os
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine


async def publish(database_url: str, snapshot: Path) -> str:
    engine = create_async_engine(database_url)
    try:
        async with engine.begin() as conn:
            await conn.execute(
                text("""
                CREATE TEMP TABLE incoming_barcodes (LIKE retail_barcodes INCLUDING ALL)
                ON COMMIT DROP
            """)
            )
            raw = await conn.get_raw_connection()
            driver = raw.driver_connection
            assert driver is not None
            with gzip.open(snapshot, "rb") as source:
                status = await driver.copy_to_table(
                    "incoming_barcodes", source=source, format="csv", encoding="UTF8"
                )
            if status == "COPY 0":
                raise ValueError("Empty barcode snapshot")
            # Readers keep seeing the previous snapshot until commit. Publishers take turns.
            await conn.execute(text("LOCK TABLE retail_barcodes IN SHARE ROW EXCLUSIVE MODE"))
            await conn.execute(text("DELETE FROM retail_barcodes"))
            await conn.execute(text("INSERT INTO retail_barcodes SELECT * FROM incoming_barcodes"))
            await conn.execute(text("ANALYZE retail_barcodes"))
            return status
    finally:
        await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    args = parser.parse_args()
    print(asyncio.run(publish(os.environ["DATABASE_URL"], args.snapshot)))
