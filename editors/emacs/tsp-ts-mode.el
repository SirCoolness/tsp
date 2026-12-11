;;; tsp-ts-mode.el --- Edit TSP and TSPX with tree-sitter -*- lexical-binding: t; -*-

(require 'treesit)

(defvar tsp-ts-executable "tsp"
  "Name or absolute path of the Type-Safe Prototyping executable.")

(defconst tsp-ts--repository "https://github.com/SirCoolness/tsp")

(dolist (entry '((tsp "tree-sitter-tsp/src") (tspx "tree-sitter-tsp/tspx/src")))
  (unless (assq (car entry) treesit-language-source-alist)
    (push (list (car entry) tsp-ts--repository "main" (cadr entry))
          treesit-language-source-alist)))

(defun tsp-ts--setup (language)
  (treesit-parser-create language)
  (setq-local comment-start "/* " comment-end " */")
  (setq-local treesit-font-lock-settings
              (treesit-font-lock-rules
               :language language :feature 'comment
               '((comment) @font-lock-comment-face)
               :language language :feature 'literal
               '([(string) (template)] @font-lock-string-face
                 [(number) (literal)] @font-lock-constant-face)
               :language language :feature 'declaration
               '((function_declaration name: (identifier) @font-lock-function-name-face)
                 (aggregate name: (identifier) @font-lock-type-face)
                 (property name: (identifier) @font-lock-property-name-face))
               :language language :feature 'keyword
               '(["function" "let" "const" "class" "record" "enum" "flow"
                  "return" "for" "in" "if" "else" "import" "from" "comptime"]
                 @font-lock-keyword-face)))
  (when (eq language 'tspx)
    (setq treesit-font-lock-settings
          (append treesit-font-lock-settings
                  (treesit-font-lock-rules
                   :language 'tspx :feature 'template
                   '((language) @font-lock-type-face
                     ["<?" "<??" "?>" "??>" "+?>" "-?>" "${" "}"]
                     @font-lock-preprocessor-face)))))
  (setq-local treesit-font-lock-feature-list
              '((comment literal) (keyword declaration template)))
  (treesit-major-mode-setup))

;;;###autoload
(define-derived-mode tsp-ts-mode prog-mode "TSP"
  "Edit Type-Safe Prototyping files."
  (tsp-ts--setup 'tsp))

;;;###autoload
(define-derived-mode tspx-ts-mode prog-mode "TSPX"
  "Edit Type-Safe Prototyping templates."
  (tsp-ts--setup 'tspx))

(add-to-list 'auto-mode-alist '("\\.tsp\\'" . tsp-ts-mode))
(add-to-list 'auto-mode-alist '("\\.tspx\\'" . tspx-ts-mode))

(with-eval-after-load 'eglot
  (let ((cmd (executable-find tsp-ts-executable)))
    (when (and cmd
               (with-temp-buffer
                 (and (equal 0 (ignore-errors (call-process cmd nil '(t t) nil "--help")))
                      (goto-char (point-min))
                      (let ((case-fold-search nil))
                        (search-forward "Type-Safe Prototyping" nil t)))))
      (add-to-list 'eglot-server-programs
                   `(((tsp-ts-mode :language-id "tsp")
                      (tspx-ts-mode :language-id "tspx")) . (,cmd "lsp"))))))

(provide 'tsp-ts-mode)
;;; tsp-ts-mode.el ends here
