![PKULaw MCP in DSH: one token, then the model calls PKULaw tools named mcp__<server>__<tool> and answers with PKULaw source links](preview.svg)

You need an access token: create an application at <https://mcp.pkulaw.com/console/apps>,
generate an access token there, then paste it into the **Access Token** field on the
**Plugins → dsh-pkulaw → details** page and save. It is written only to the DSH credential
`PKULAW_MCP_TOKEN`, is never shown again, and is checked against PKULaw right away. Setting a
same-named environment variable outside the app also works, but needs a DSH restart.

Without a token the plugin still activates, opens no connection, registers no PKULaw tools, and
the prompt tells the model to say PKULaw is not connected rather than invent statute text or links.
