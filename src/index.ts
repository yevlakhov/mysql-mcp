#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import mysql from "mysql2/promise";

// Configuration from environment variables
const config = {
  host: process.env.MYSQL_HOST || "127.0.0.1",
  port: parseInt(process.env.MYSQL_PORT || "3306", 10),
  user: process.env.MYSQL_USER || "root",
  password: process.env.MYSQL_PASSWORD || "",
  database: process.env.MYSQL_DATABASE || "",
  allowInsert: process.env.ALLOW_INSERT_OPERATION === "true",
  allowUpdate: process.env.ALLOW_UPDATE_OPERATION === "true",
  allowDelete: process.env.ALLOW_DELETE_OPERATION === "true",
};

// Connection pool
let pool: mysql.Pool | null = null;

function getPool(): mysql.Pool {
  if (!pool) {
    pool = mysql.createPool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database,
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
    });
  }
  return pool;
}

// Execute query
async function executeQuery(
  query: string,
  params: unknown[] = []
): Promise<{ rows: unknown; fields?: unknown }> {
  const pool = getPool();
  const [rows, fields] = await pool.execute(query, params);
  return { rows, fields };
}

// Tool definitions
const tools: Tool[] = [
  {
    name: "mysql_query",
    description:
      "Execute a SELECT query on the MySQL/MariaDB database. Use this for reading data from tables.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "The SELECT SQL query to execute. Must start with SELECT.",
        },
        params: {
          type: "array",
          items: { type: "string" },
          description:
            "Optional parameters for prepared statement (use ? placeholders in query)",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "mysql_insert",
    description:
      "Execute an INSERT query on the MySQL/MariaDB database. Use this for inserting new data into tables.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "The INSERT SQL query to execute. Must start with INSERT.",
        },
        params: {
          type: "array",
          items: { type: "string" },
          description:
            "Optional parameters for prepared statement (use ? placeholders in query)",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "mysql_update",
    description:
      "Execute an UPDATE query on the MySQL/MariaDB database. Use this for updating existing data in tables.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "The UPDATE SQL query to execute. Must start with UPDATE.",
        },
        params: {
          type: "array",
          items: { type: "string" },
          description:
            "Optional parameters for prepared statement (use ? placeholders in query)",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "mysql_delete",
    description:
      "Execute a DELETE query on the MySQL/MariaDB database. Use this for deleting data from tables.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "The DELETE SQL query to execute. Must start with DELETE.",
        },
        params: {
          type: "array",
          items: { type: "string" },
          description:
            "Optional parameters for prepared statement (use ? placeholders in query)",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "mysql_describe",
    description:
      "Get the structure of a table (columns, types, keys). Use DESCRIBE table_name or SHOW CREATE TABLE table_name.",
    inputSchema: {
      type: "object",
      properties: {
        table: {
          type: "string",
          description: "The name of the table to describe",
        },
      },
      required: ["table"],
    },
  },
  {
    name: "mysql_list_tables",
    description:
      "List all tables in the current database.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
  },
];

// Create server
const server = new Server(
  {
    name: "mysql-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Tools list handler
server.setRequestHandler(ListToolsRequestSchema, async () => {
  // Filter tools based on permissions
  const availableTools = tools.filter((tool) => {
    if (tool.name === "mysql_insert" && !config.allowInsert) return false;
    if (tool.name === "mysql_update" && !config.allowUpdate) return false;
    if (tool.name === "mysql_delete" && !config.allowDelete) return false;
    return true;
  });

  return { tools: availableTools };
});

// Tool call handler
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "mysql_query": {
        const query = (args as { query: string; params?: string[] }).query;
        const params = (args as { query: string; params?: string[] }).params || [];

        // Validate that this is a SELECT query
        const normalizedQuery = query.trim().toUpperCase();
        if (!normalizedQuery.startsWith("SELECT") && !normalizedQuery.startsWith("SHOW")) {
          return {
            content: [
              {
                type: "text",
                text: "Error: mysql_query only allows SELECT and SHOW queries. Use mysql_insert, mysql_update, or mysql_delete for other operations.",
              },
            ],
            isError: true,
          };
        }

        const result = await executeQuery(query, params);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result.rows, null, 2),
            },
          ],
        };
      }

      case "mysql_insert": {
        if (!config.allowInsert) {
          return {
            content: [
              {
                type: "text",
                text: "Error: INSERT operations are not allowed. Set ALLOW_INSERT_OPERATION=true to enable.",
              },
            ],
            isError: true,
          };
        }

        const query = (args as { query: string; params?: string[] }).query;
        const params = (args as { query: string; params?: string[] }).params || [];

        // Validate that this is an INSERT query
        if (!query.trim().toUpperCase().startsWith("INSERT")) {
          return {
            content: [
              {
                type: "text",
                text: "Error: mysql_insert only allows INSERT queries.",
              },
            ],
            isError: true,
          };
        }

        const result = await executeQuery(query, params);
        const resultInfo = result.rows as mysql.ResultSetHeader;
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                affectedRows: resultInfo.affectedRows,
                insertId: resultInfo.insertId,
                message: "Insert successful",
              }, null, 2),
            },
          ],
        };
      }

      case "mysql_update": {
        if (!config.allowUpdate) {
          return {
            content: [
              {
                type: "text",
                text: "Error: UPDATE operations are not allowed. Set ALLOW_UPDATE_OPERATION=true to enable.",
              },
            ],
            isError: true,
          };
        }

        const query = (args as { query: string; params?: string[] }).query;
        const params = (args as { query: string; params?: string[] }).params || [];

        // Validate that this is an UPDATE query
        if (!query.trim().toUpperCase().startsWith("UPDATE")) {
          return {
            content: [
              {
                type: "text",
                text: "Error: mysql_update only allows UPDATE queries.",
              },
            ],
            isError: true,
          };
        }

        const result = await executeQuery(query, params);
        const resultInfo = result.rows as mysql.ResultSetHeader;
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                affectedRows: resultInfo.affectedRows,
                changedRows: resultInfo.changedRows,
                message: "Update successful",
              }, null, 2),
            },
          ],
        };
      }

      case "mysql_delete": {
        if (!config.allowDelete) {
          return {
            content: [
              {
                type: "text",
                text: "Error: DELETE operations are not allowed. Set ALLOW_DELETE_OPERATION=true to enable.",
              },
            ],
            isError: true,
          };
        }

        const query = (args as { query: string; params?: string[] }).query;
        const params = (args as { query: string; params?: string[] }).params || [];

        // Validate that this is a DELETE query
        if (!query.trim().toUpperCase().startsWith("DELETE")) {
          return {
            content: [
              {
                type: "text",
                text: "Error: mysql_delete only allows DELETE queries.",
              },
            ],
            isError: true,
          };
        }

        const result = await executeQuery(query, params);
        const resultInfo = result.rows as mysql.ResultSetHeader;
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                affectedRows: resultInfo.affectedRows,
                message: "Delete successful",
              }, null, 2),
            },
          ],
        };
      }

      case "mysql_describe": {
        const table = (args as { table: string }).table;
        
        // Sanitize table name to prevent SQL injection
        if (!/^[a-zA-Z0-9_]+$/.test(table)) {
          return {
            content: [
              {
                type: "text",
                text: "Error: Invalid table name. Only alphanumeric characters and underscores are allowed.",
              },
            ],
            isError: true,
          };
        }

        const result = await executeQuery(`DESCRIBE \`${table}\``);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result.rows, null, 2),
            },
          ],
        };
      }

      case "mysql_list_tables": {
        const result = await executeQuery("SHOW TABLES");
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result.rows, null, 2),
            },
          ],
        };
      }

      default:
        return {
          content: [
            {
              type: "text",
              text: `Unknown tool: ${name}`,
            },
          ],
          isError: true,
        };
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      content: [
        {
          type: "text",
          text: `Database error: ${errorMessage}`,
        },
      ],
      isError: true,
    };
  }
});

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("MySQL MCP server started");
  console.error(`Connected to: ${config.host}:${config.port}/${config.database}`);
  console.error(`INSERT allowed: ${config.allowInsert}`);
  console.error(`UPDATE allowed: ${config.allowUpdate}`);
  console.error(`DELETE allowed: ${config.allowDelete}`);
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
