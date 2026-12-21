vim.opt.clipboard = "unnamedplus"
-- Over SSH, copy/paste via the terminal (OSC 52); locally Neovim uses pbcopy/pbpaste
if vim.env.SSH_TTY then
  vim.g.clipboard = {
    name = "OSC 52",
    copy = {
      ["+"] = require("vim.ui.clipboard.osc52").copy("+"),
      ["*"] = require("vim.ui.clipboard.osc52").copy("*"),
    },
    paste = {
      ["+"] = require("vim.ui.clipboard.osc52").paste("+"),
      ["*"] = require("vim.ui.clipboard.osc52").paste("*"),
    },
  }
end

vim.g.lazyvim_python_lsp = "pyright"
vim.g.autoformat = true
-- vim.diagnostic.enable(false)
