local M = {}

function M.setup(repo)
  local runtime = vim.fs.joinpath(repo, "editors", "nvim")
  vim.opt.runtimepath:prepend(runtime)
  dofile(runtime .. "/ftdetect/tsp.lua")

  local group = vim.api.nvim_create_augroup("tsp", { clear = true })
  vim.api.nvim_create_autocmd("User", {
    group = group,
    pattern = "TSUpdate",
    callback = function()
      local parsers = require("nvim-treesitter.parsers")
      local grammar = repo .. "/tree-sitter-tsp"
      parsers.tsp = { install_info = { path = grammar } }
      parsers.tspx = { install_info = { path = grammar .. "/tspx" } }
    end,
  })
  vim.api.nvim_create_autocmd("FileType", {
    group = group,
    pattern = { "tsp", "tspx" },
    callback = function(event)
      vim.bo[event.buf].commentstring = "/* %s */"
      if vim.treesitter.language.add(event.match) then
        vim.treesitter.start(event.buf, event.match)
      end
    end,
  })

  local cmd = vim.fn.exepath(vim.g.tsp_cmd or "tsp")
  local ok, result = pcall(function()
    return vim.system({ cmd, "--help" }, { text = true }):wait(2000)
  end)
  if not (ok and result.code == 0
      and ((result.stdout or "") .. (result.stderr or "")):find("Type-Safe Prototyping", 1, true)) then
    vim.notify_once("Set vim.g.tsp_cmd to the Type-Safe Prototyping executable and restart Neovim.",
      vim.log.levels.WARN)
    return
  end
  vim.lsp.config("tsp", {
    cmd = { cmd, "lsp" },
    filetypes = { "tsp", "tspx" },
    root_markers = { ".git" },
  })
  vim.lsp.enable("tsp")
end

return M
