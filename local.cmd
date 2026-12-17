@echo off
rem Internetsiz zal rejimi. Ikki marta bosing yoki:
rem   local.cmd                     ishga tushirish
rem   local.cmd 192.168.1.10        aniq IP bilan ishga tushirish
rem   local.cmd cert                sertifikatni VPS'dan olish (internet kerak)
rem   local.cmd cert root@server 2222   boshqa SSH manzil va port bilan
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\local.ps1" %*
pause
