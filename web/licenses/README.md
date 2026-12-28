# License texts kept here

The site serves every third-party license text at `<site>/licenses/` and lists
them on the credits page (`#/credits`), from `web/plugins/licenses-plugin.ts`.
Most come from the packages themselves. These two do not ship a license file,
so they are copied here from the project's own repository, at the exact
release the site uses:

| File | Copied from |
|---|---|
| `pyodide-LICENSE.txt` | https://github.com/pyodide/pyodide/blob/314.0.8/LICENSE |
| `cpython-LICENSE.txt` | https://github.com/python/cpython/blob/v3.14.2/LICENSE |

When Pyodide is updated (and with it Python), copy both again from the new
release tags. A test (`web/plugins/licenses-plugin.test.ts`) fails if a
listed license text is missing or empty.
