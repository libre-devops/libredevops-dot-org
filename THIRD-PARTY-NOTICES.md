# Third-party notices

The site's own code is under the MIT licence ([LICENSE](LICENSE)). This is what it ships that
somebody else wrote.

## IAM Dataset

Every built-in Azure role and the name of every Azure operation, for the role finder.

- **Source:** [github.com/iann0036/iam-dataset](https://github.com/iann0036/iam-dataset), the files
  `azure/built-in-roles-raw.json` and `azure/provider-operations.json`. The commit is in
  `public/data/azure-roles.json`, which `npm run roles` writes.
- **Changed:** cut down to names, ids, descriptions and permissions, with counts and marks added.
- **What it sends:** nothing. It is a data file, and only the role finder's page loads it.
- **Licence:** MIT.

> MIT License
>
> Copyright (c) 2021 Ian Mckay
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## Azure documentation

The category of each documented role, and how many of them grant something different there.

- **Source:** [github.com/MicrosoftDocs/azure-docs](https://github.com/MicrosoftDocs/azure-docs),
  the pages in `articles/role-based-access-control/built-in-roles/`, by Microsoft.
- **Changed:** only the role ids and the category names are kept.
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Microsoft Graph permission data and command metadata

Every published Microsoft Graph call with the permissions it takes, and the call behind each
Microsoft Graph PowerShell command, for the Graph permission finder.

- **Source:** [github.com/microsoftgraph/microsoft-graph-devx-content](https://github.com/microsoftgraph/microsoft-graph-devx-content),
  the file `permissions/new/permissions.json`, and
  [github.com/microsoftgraph/msgraph-sdk-powershell](https://github.com/microsoftgraph/msgraph-sdk-powershell),
  the file `MgCommandMetadata.json`. The commits are in `public/data/graph-permissions.json` and
  `public/data/graph-commands.json`, which `npm run graph-permissions` writes.
- **Changed:** cut down to names, addresses, methods, levels and marks. A few calls the first file
  leaves out or marks wrongly are written in from their reference pages: `FROM_PAGES` in
  `scripts/fetch-graph-permissions.mjs` lists them.
- **What it sends:** nothing. They are data files, and only the Graph permission finder's page loads
  them.
- **Licence:** MIT, both.

> MIT License
>
> Copyright (c) 2020 Microsoft Graph
> Copyright 2019 Microsoft Graph
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## Microsoft Graph permissions reference

Which forms each permission comes in, and whether an administrator has to consent, for the same tool.

- **Source:** [github.com/microsoftgraph/microsoft-graph-docs-contrib](https://github.com/microsoftgraph/microsoft-graph-docs-contrib),
  the page `concepts/permissions-reference.md`, by Microsoft. The commit is in
  `public/data/graph-permissions.json`.
- **Changed:** used to correct the data above. Only permission names are kept.
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
