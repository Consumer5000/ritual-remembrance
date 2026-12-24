' Silent desktop launcher for Ritual Remembrance (no lingering console window)
Option Explicit

Dim fso, shell, here
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = here

' Show terminal only if first-time setup is missing
If Not fso.FileExists(here & "\node_modules\.bin\electron.cmd") Or Not fso.FileExists(here & "\dist\index.html") Then
  shell.Run "cmd /c node """ & here & "\scripts\smart-launch.mjs""", 1, False
Else
  shell.Run "node """ & here & "\scripts\smart-launch.mjs"" --silent", 0, False
End If
