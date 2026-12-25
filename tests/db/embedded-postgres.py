"""Start an embedded PostgreSQL server for the RLS test suite.

Prints one line:  URI=<connection uri>
and keeps running until the parent kills it. Requires the `pgserver` pip
package (pip install pgserver). Only used by `npm run test:db` when
DATABASE_URL is not set.
"""
import sys
import tempfile
import time

import pgserver


def main() -> None:
    data_dir = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix="kendrit-pg-")
    server = pgserver.get_server(data_dir)
    print("URI=" + server.get_uri(), flush=True)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        server.cleanup()


if __name__ == "__main__":
    main()
