package com.zhibrary.book;
import jakarta.persistence.*;
import java.time.LocalDate;
@Entity @Table(name="books", uniqueConstraints=@UniqueConstraint(name="uk_book_isbn", columnNames="isbn"))
public class Book {
 @Id @GeneratedValue(strategy=GenerationType.IDENTITY) private Long id; @Column(nullable=false) private String title; @Column(nullable=false) private String isbn; @Column(nullable=false) private String author; @Column(nullable=false) private String category; @Column(name="publication_year") private Integer publicationYear; private String coverImage; @Enumerated(EnumType.STRING) @Column(nullable=false) private BookStatus status=BookStatus.AVAILABLE; @Column(nullable=false) private LocalDate dateAdded=LocalDate.now();
 @Column(length=4000) private String description;
 @ElementCollection(fetch=FetchType.EAGER) @OrderColumn(name="copy_index") @Enumerated(EnumType.STRING) private java.util.List<BookStatus> copies=new java.util.ArrayList<>();
 @Transient private int reservedCopies;
 @com.fasterxml.jackson.annotation.JsonProperty(access=com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY) public int getBorrowableCopies(){return Math.max(0,getAvailableCopies()-reservedCopies);}
 public void setReservedCopies(int value){reservedCopies=value;}
 private LocalDate expectedDate;
 public LocalDate getExpectedDate(){return expectedDate;} public void setExpectedDate(LocalDate value){expectedDate=value;}
 public String getDescription(){return description;} public void setDescription(String value){description=value;}
 @com.fasterxml.jackson.annotation.JsonProperty(access=com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY) public java.util.List<BookStatus> getCopies(){return copies.isEmpty()?java.util.List.of(status):java.util.List.copyOf(copies);}
 @com.fasterxml.jackson.annotation.JsonProperty(access=com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY) public int getAvailableCopies(){return (int)getCopies().stream().filter(s->s==BookStatus.AVAILABLE).count();}
 public int getNumberOfCopies(){return getCopies().size();}
 public void setNumberOfCopies(int count){if(count<1||count>500)throw new IllegalArgumentException("Copies must be between 1 and 500."); ensureCopies(); if(count<copies.size())throw new IllegalArgumentException("Keep existing copies; update individual copy status instead.");while(copies.size()<count)copies.add(BookStatus.AVAILABLE);sync();}
 private void ensureCopies(){if(copies.isEmpty())copies.add(status);}
 private void sync(){status=copies.contains(BookStatus.AVAILABLE)?BookStatus.AVAILABLE:copies.contains(BookStatus.BORROWED)?BookStatus.BORROWED:copies.get(0);}
 public int checkout(){ensureCopies();int index=copies.indexOf(BookStatus.AVAILABLE);if(index<0)throw new IllegalArgumentException("No available copies.");copies.set(index,BookStatus.BORROWED);sync();return index;}
 public void returnCopy(Integer index,BookStatus condition){ensureCopies();int i=index==null?copies.indexOf(BookStatus.BORROWED):index;if(i<0||i>=copies.size())throw new IllegalArgumentException("Loan copy is missing.");copies.set(i,condition);sync();}
 public void updateCopy(int index,BookStatus value){ensureCopies();if(index<0||index>=copies.size())throw new IllegalArgumentException("Invalid copy.");if(copies.get(index)==BookStatus.BORROWED||value==BookStatus.BORROWED)throw new IllegalArgumentException("Use checkout or return for borrowed copies.");copies.set(index,value);sync();}
 protected Book(){} public Book(String title,String isbn,String author,String category,Integer year,String coverImage){this.title=title;this.isbn=isbn;this.author=author;this.category=category;this.publicationYear=year;this.coverImage=coverImage;}
 public Long getId(){return id;} public String getTitle(){return title;} public String getIsbn(){return isbn;} public String getAuthor(){return author;} public String getCategory(){return category;} public Integer getPublicationYear(){return publicationYear;} public String getCoverImage(){return coverImage;} @com.fasterxml.jackson.annotation.JsonProperty(access=com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY) public BookStatus getStatus(){return status;} public LocalDate getDateAdded(){return dateAdded;}
 public void update(String title,String isbn,String author,String category,Integer year,String coverImage){this.title=title;this.isbn=isbn;this.author=author;this.category=category;this.publicationYear=year;this.coverImage=coverImage;} public void setStatus(BookStatus status){ensureCopies();copies.set(0,status);sync();}
}
