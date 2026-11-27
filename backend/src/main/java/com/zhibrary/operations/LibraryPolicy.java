package com.zhibrary.operations;
import jakarta.persistence.*;
@Entity public class LibraryPolicy {
 @Id private Long id=1L; private int maxBooks=3; private int loanDays=7;
 public int getMaxBooks(){return maxBooks;} public int getLoanDays(){return loanDays;}
 public void update(int max,int days){if(max<1||max>100||days<1||days>365)throw new IllegalArgumentException("Maximum books must be 1–100 and loan days 1–365.");maxBooks=max;loanDays=days;}
}