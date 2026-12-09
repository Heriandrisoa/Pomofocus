' Runs the Pomofocus server without a console window and waits for it,
' so the scheduled task stays "Running" and can restart the server if it crashes.
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
shell.CurrentDirectory = root & "\server"
shell.Environment("Process")("LOG_FILE") = root & "\data\server.log"
code = shell.Run("""" & WScript.Arguments(0) & """ """ & root & "\server\src\index.ts""", 0, True)
WScript.Quit code
