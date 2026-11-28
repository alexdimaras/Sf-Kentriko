' SF Kentro - opens the program WITHOUT a black window (28/11).
' The desktop icon "SF Kentro" runs this. It starts SF-Kentro.cmd hidden ("kryfa"): updates, the database, the phone
' link and the program run in the background, the program writes its log in logs\server.log, the browser opens.
' Only the very first time (the address of the database is asked once) the window is shown.
' Stop / restart / log: inside the program, Rythmiseis -> Systima -> "Ekdosi programmatos".
' (ASCII only: a .vbs file is read in the code page of Windows)
Option Explicit
Dim sh, fso, dest, cmdFile
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dest = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\SF-Kentro-Topiko"
cmdFile = dest & "\SF-Kentro.cmd"
If Not fso.FileExists(cmdFile) Then
  MsgBox "Den vrethike to " & cmdFile & vbCrLf & "Anoixe mia fora to SF-Kentro-Topiko.cmd.", vbExclamation, "SF Kentro"
  WScript.Quit 1
End If
If Not fso.FileExists(dest & "\config\db.txt") Then
  sh.Run """" & cmdFile & """", 1, False
Else
  sh.Run "cmd /c """"" & cmdFile & """ kryfa""", 0, False
End If
