' Silent desktop launcher for Ritual Remembrance (no lingering console window)
Option Explicit

Dim fso, shell, here, q, nodeCheck, needsVisible, exitCode, logPath, logStream, logText, detail
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
q = Chr(34)
here = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = here

nodeCheck = shell.Run("cmd /c where node >nul 2>nul", 0, True)
If nodeCheck <> 0 Then
  MsgBox "Node.js was not found on this PC." & vbCrLf & vbCrLf & _
    "Please install Node.js LTS from https://nodejs.org/ and try again.", _
    vbCritical, "Ritual Remembrance"
  WScript.Quit 1
End If

needsVisible = (Not fso.FileExists(here & "\node_modules\electron\dist\electron.exe")) _
  Or (Not fso.FileExists(here & "\dist\index.html")) _
  Or (Not fso.FileExists(here & "\dist-electron\main.js"))

If needsVisible Then
  shell.Run "cmd /c " & q & q & here & "\Launch Ritual Remembrance.bat" & q & q, 1, False
  WScript.Quit 0
End If

exitCode = shell.Run("node " & q & here & "\scripts\smart-launch.mjs" & q & " --silent", 0, True)
If exitCode <> 0 Then
  detail = ""
  logPath = here & "\.ritual-launch.log"
  If fso.FileExists(logPath) Then
    On Error Resume Next
    Set logStream = fso.OpenTextFile(logPath, 1)
    logText = logStream.ReadAll
    logStream.Close
    On Error GoTo 0
    If Len(logText) > 900 Then
      detail = Right(logText, 900)
    Else
      detail = logText
    End If
  End If

  If Len(Trim(detail)) > 0 Then
    MsgBox "Ritual Remembrance failed to start (exit code " & exitCode & ")." & vbCrLf & vbCrLf & _
      detail & vbCrLf & vbCrLf & _
      "Try double-clicking ""Launch Ritual Remembrance.bat"" in the app folder for full output.", _
      vbCritical, "Ritual Remembrance"
  Else
    MsgBox "Ritual Remembrance failed to start (exit code " & exitCode & ")." & vbCrLf & vbCrLf & _
      "Try double-clicking ""Launch Ritual Remembrance.bat"" in the app folder for full output.", _
      vbCritical, "Ritual Remembrance"
  End If
  WScript.Quit exitCode
End If
