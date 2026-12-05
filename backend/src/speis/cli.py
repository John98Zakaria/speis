from click import Group
from litestar.plugins import CLIPluginProtocol


class SpeisCLIPlugin(CLIPluginProtocol):
    def on_cli_init(self, cli: Group) -> None:
        @cli.group(help="Speis maintenance commands")
        def speis() -> None:
            pass

        @speis.command(name="sync-foods", help="Sync the built-in food catalog into the database")
        def sync_foods() -> None:
            pass
